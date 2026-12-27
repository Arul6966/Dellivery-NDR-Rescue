import {
  detectLanguage,
  extractAddressFromText,
  getInitialGreeting,
  getValidReattemptDates,
  isActionAllowedForBrand,
  validateAddressInput,
  validateReattemptDateAndSlot,
} from '../src/lib/ndrRules';
import type { ChatMessage, ConversationRecord, OutcomeType, ShipmentRecord, SupportedLanguage } from '../src/types/ndr';
import { deterministicClassifyTurn, isGeminiConfigured, runGeminiNdrTurn } from './geminiAgent';
import { store } from './store';
import { tmsClient } from './tmsClient';

function findBrand(brandName: string) {
  return store.db.brand_configs.find((b) => b.name.toLowerCase() === brandName.toLowerCase());
}

export async function startConversationForAwb(params: {
  awb: string;
  tmsApiKeyOverride?: string;
  preferredLanguage?: SupportedLanguage;
  forceRestart?: boolean;
}): Promise<{ conversation: ConversationRecord; initialMessages: ChatMessage[]; shipment: ShipmentRecord }> {
  const { awb, tmsApiKeyOverride, preferredLanguage, forceRestart } = params;

  let shipment = store.db.shipments.find((s) => s.awb === awb);
  if (!shipment && tmsApiKeyOverride) {
    const rawNdr = await tmsClient.getNdrByAwb(awb, tmsApiKeyOverride);
    if (rawNdr) {
      shipment = tmsClient.mapRawNdrToShipment(rawNdr);
      tmsClient.upsertShipment(shipment, rawNdr);
    } else {
      const rawShip = await tmsClient.getShipment(awb, tmsApiKeyOverride);
      if (rawShip) {
        shipment = {
          awb: rawShip.awb,
          ndrId: `NDR-${rawShip.awb}`,
          brand: rawShip.brand || 'Wakefit',
          customerName: 'Customer',
          customerPhoneMasked: '******0000',
          addressMasked: `***, ${rawShip.address?.city || 'City'} (${rawShip.address?.pincode || '000000'})`,
          city: rawShip.address?.city || 'Mumbai',
          pincode: rawShip.address?.pincode || '400001',
          reasonCode: 'CUSTOMER_NOT_REACHABLE',
          courierRemark: 'Fetched from TMS',
          paymentMode: rawShip.payment_mode === 'PREPAID' ? 'PREPAID' : 'COD',
          codAmount: rawShip.cod_amount || 0,
          attemptNo: 1,
          attemptedAt: new Date().toISOString(),
          shipmentStatus: 'NDR',
          conversationStatus: 'ACTIVE',
          aiResolution: null,
          language: preferredLanguage || 'en',
          nextAttemptDate: null,
          nextAttemptSlot: null,
          paymentLink: null,
          optedOut: Boolean(rawShip.opted_out),
          items: [{ sku: 'SKU-TMS', name: 'Parcel', qty: 1 }],
          source: 'TMS_LIVE',
          lastUpdated: new Date().toISOString(),
        };
        store.db.shipments.unshift(shipment);
      }
    }
  }

  if (!shipment) {
    throw new Error(`Shipment ${awb} not found in local store or TMS sandbox.`);
  }

  if (!forceRestart) {
    const existing = store.db.conversations.find((c) => c.awb === awb && c.status !== 'OPTED_OUT');
    if (existing) {
      if (tmsApiKeyOverride) {
        existing.tmsApiKeyOverride = tmsApiKeyOverride;
        store.schedulePersist();
      }
      const msgs = store.db.messages.filter((m) => m.conversationId === existing.id);
      return { conversation: existing, initialMessages: msgs, shipment };
    }
  }

  const lang = preferredLanguage || shipment.language || 'en';
  const convId = `conv-${awb}-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const conv: ConversationRecord = {
    id: convId,
    awb: shipment.awb,
    ndrId: shipment.ndrId,
    brand: shipment.brand,
    customerName: shipment.customerName,
    language: lang,
    reasonCode: shipment.reasonCode,
    status: shipment.optedOut ? 'OPTED_OUT' : 'ACTIVE',
    outcome: shipment.optedOut ? 'CUSTOMER_OPTED_OUT' : 'PENDING_CUSTOMER_RESPONSE',
    aiPaused: false,
    reminderSent: false,
    requiresHuman: false,
    lastMessageAt: now,
    createdAt: now,
    totalTokens: 0,
    totalCostInr: 0,
    tmsApiKeyOverride,
  };
  store.db.conversations.unshift(conv);

  const greetingText = shipment.optedOut
    ? 'This customer has previously opted out of delivery communications.'
    : getInitialGreeting(shipment.reasonCode, shipment.customerName, lang, shipment.brand, getValidReattemptDates());

  const initialMsg: ChatMessage = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    conversationId: convId,
    sender: shipment.optedOut ? 'SYSTEM' : 'AI',
    text: greetingText,
    language: lang,
    timestamp: now,
    deliveryStatus: 'DELIVERED',
  };
  store.db.messages.push(initialMsg);

  store.addTimeline({
    awb: shipment.awb,
    eventType: 'CONVERSATION_INITIATED',
    title: 'AI conversation initiated',
    detail: `Outreach sent in ${lang.toUpperCase()} for ${shipment.reasonCode}`,
    timestamp: now,
    actor: 'AI',
  });
  store.schedulePersist();

  return { conversation: conv, initialMessages: [initialMsg], shipment };
}

export async function processCustomerMessage(params: {
  conversationId: string;
  text: string;
  sender?: 'CUSTOMER' | 'OPERATOR';
  preferLiveGemini?: boolean;
}): Promise<{
  conversation: ConversationRecord;
  shipment: ShipmentRecord;
  addedMessages: ChatMessage[];
  tmsResult?: { verified: boolean; error?: string; idempotencyKey?: string; recoveredAfterTimeout?: boolean };
}> {
  const { conversationId, text, sender = 'CUSTOMER', preferLiveGemini = true } = params;
  const conv = store.db.conversations.find((c) => c.id === conversationId);
  if (!conv) {
    throw new Error(`Conversation ${conversationId} not found.`);
  }
  const shipment = store.db.shipments.find((s) => s.awb === conv.awb);
  if (!shipment) {
    throw new Error(`Shipment ${conv.awb} not found.`);
  }

  const now = new Date().toISOString();
  const detectedLang = sender === 'CUSTOMER' ? detectLanguage(text) : conv.language;

  const incomingMsg: ChatMessage = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    conversationId,
    sender,
    text: text.trim(),
    language: detectedLang,
    timestamp: now,
    deliveryStatus: 'READ',
  };
  store.db.messages.push(incomingMsg);
  conv.lastMessageAt = now;
  if (sender === 'CUSTOMER') {
    conv.language = detectedLang;
    shipment.language = detectedLang;
    store.addTimeline({
      awb: shipment.awb,
      eventType: 'CUSTOMER_REPLY_RECEIVED',
      title: 'Customer reply received',
      detail: `Language: ${detectedLang.toUpperCase()}`,
      timestamp: now,
      actor: 'CUSTOMER',
    });
  } else {
    store.addTimeline({
      awb: shipment.awb,
      eventType: 'CUSTOMER_CONTACTED',
      title: 'Manual operator reply sent',
      detail: 'Human operator responded directly to customer',
      timestamp: now,
      actor: 'OPERATOR',
    });
    store.schedulePersist();
    return { conversation: conv, shipment, addedMessages: [incomingMsg] };
  }

  // Never auto-reply to opted-out customers or paused conversations
  if (conv.aiPaused || conv.status === 'HUMAN_TAKEOVER') {
    const sysNote: ChatMessage = {
      id: `msg-${Date.now()}-sys`,
      conversationId,
      sender: 'SYSTEM',
      text: 'AI auto-reply is paused because a human operator currently owns this conversation.',
      language: detectedLang,
      timestamp: new Date().toISOString(),
      deliveryStatus: 'DELIVERED',
    };
    store.db.messages.push(sysNote);
    store.schedulePersist();
    return { conversation: conv, shipment, addedMessages: [incomingMsg, sysNote] };
  }

  if (shipment.optedOut) {
    const blocked: ChatMessage = {
      id: `msg-${Date.now()}-opt`,
      conversationId,
      sender: 'SYSTEM',
      text: 'This customer has opted out. No automated outbound message will be sent.',
      language: detectedLang,
      timestamp: new Date().toISOString(),
      deliveryStatus: 'DELIVERED',
    };
    store.db.messages.push(blocked);
    store.schedulePersist();
    return { conversation: conv, shipment, addedMessages: [incomingMsg, blocked] };
  }

  const brand = findBrand(shipment.brand);
  const history = store.db.messages.filter((m) => m.conversationId === conversationId);
  const validDates = getValidReattemptDates();

  let decision;
  if (preferLiveGemini && isGeminiConfigured()) {
    try {
      decision = await runGeminiNdrTurn({ customerMessage: text, history, shipment, brand });
    } catch (err) {
      // Fallback transparently to rule guard while noting the upstream error in reasoning
      const fallback = deterministicClassifyTurn(text, shipment, validDates);
      fallback.reasoning = `Gemini unavailable (${err instanceof Error ? err.message : 'error'}); rule guard applied.`;
      decision = fallback;
    }
  } else {
    decision = deterministicClassifyTurn(text, shipment, validDates);
  }

  conv.language = decision.detectedLanguage;
  conv.totalTokens += decision.tokensUsed;
  conv.totalCostInr = Number((conv.totalCostInr + decision.costInr).toFixed(2));
  conv.lastAiDecision = {
    intent: decision.intent,
    confidence: decision.confidence,
    proposedAction: decision.intent,
    reasoning: decision.reasoning,
    extractedData: decision.extractedAddress
      ? Object.fromEntries(Object.entries(decision.extractedAddress).filter(([, v]) => Boolean(v)) as Array<[string, string]>)
      : decision.extractedDate
      ? { date: decision.extractedDate, slot: decision.extractedSlot || 'morning' }
      : undefined,
    at: new Date().toISOString(),
  };

  let finalReplyText = decision.replyText;
  let finalOutcome: OutcomeType = decision.intent;
  let tmsResult: {
    verified: boolean;
    error?: string;
    idempotencyKey?: string;
    recoveredAfterTimeout?: boolean;
    shipment?: { payment_link?: string };
  } | undefined;

  // Enforce brand allowed-actions policy before any TMS write
  if (!isActionAllowedForBrand(brand, finalOutcome)) {
    finalOutcome = 'HUMAN_TAKEOVER';
    conv.requiresHuman = true;
    conv.aiPaused = true;
    conv.status = 'HUMAN_TAKEOVER';
    conv.escalationReason = `Action ${decision.intent} is restricted by ${shipment.brand} brand policy.`;
    finalReplyText = `Our policy for ${shipment.brand} requires a human specialist to handle this request. I have escalated your order right away.`;
    store.addTimeline({
      awb: shipment.awb,
      eventType: 'HUMAN_TAKEOVER',
      title: 'Escalated due to brand policy',
      detail: `${decision.intent} disallowed for ${shipment.brand}`,
      timestamp: new Date().toISOString(),
      actor: 'SYSTEM',
    });
  } else {
    // Execute verified backend + TMS actions strictly when appropriate
    if (finalOutcome === 'CUSTOMER_OPTED_OUT') {
      shipment.optedOut = true;
      shipment.shipmentStatus = 'OPTED_OUT';
      shipment.conversationStatus = 'OPTED_OUT';
      shipment.aiResolution = 'CUSTOMER_OPTED_OUT';
      conv.status = 'OPTED_OUT';
      conv.outcome = 'CUSTOMER_OPTED_OUT';
      conv.resolvedAt = new Date().toISOString();
      store.db.customer_opt_outs.unshift({
        awb: shipment.awb,
        reason: 'Customer requested STOP opt-out',
        optedOutAt: new Date().toISOString(),
        source: 'AI_AGENT',
      });
      if (shipment.source === 'TMS_LIVE' || conv.tmsApiKeyOverride) {
        tmsResult = await tmsClient.optOut(shipment.awb, conv.tmsApiKeyOverride);
      }
      store.addTimeline({
        awb: shipment.awb,
        eventType: 'CUSTOMER_OPTED_OUT',
        title: 'Customer opted out',
        detail: 'All future outreach halted immediately.',
        timestamp: new Date().toISOString(),
        actor: 'CUSTOMER',
      });
    } else if (finalOutcome === 'HUMAN_TAKEOVER') {
      conv.requiresHuman = true;
      conv.aiPaused = true;
      conv.status = 'HUMAN_TAKEOVER';
      conv.outcome = 'HUMAN_TAKEOVER';
      conv.escalationReason = decision.reasoning;
      shipment.conversationStatus = 'HUMAN_TAKEOVER';
      shipment.aiResolution = 'HUMAN_TAKEOVER';
      store.addTimeline({
        awb: shipment.awb,
        eventType: 'HUMAN_TAKEOVER',
        title: 'Flagged for human takeover',
        detail: decision.reasoning,
        timestamp: new Date().toISOString(),
        actor: 'AI',
      });
    } else if (finalOutcome === 'REATTEMPT_SCHEDULED') {
      const targetDate = decision.extractedDate || validDates[1] || validDates[0];
      const targetSlot = decision.extractedSlot || 'morning';
      const check = validateReattemptDateAndSlot(targetDate, targetSlot);
      if (!check.valid || !check.normalizedSlot) {
        finalOutcome = 'PENDING_CUSTOMER_RESPONSE';
        finalReplyText = `${check.reason} Please pick one of: ${validDates.join(', ')} (morning, afternoon, or evening).`;
      } else {
        store.addTimeline({
          awb: shipment.awb,
          eventType: 'SLOT_COLLECTED',
          title: 'Delivery slot collected',
          detail: `${targetDate} (${check.normalizedSlot})`,
          timestamp: new Date().toISOString(),
          actor: 'AI',
        });
        if (shipment.source === 'TMS_LIVE' || conv.tmsApiKeyOverride) {
          store.addTimeline({
            awb: shipment.awb,
            eventType: 'TMS_UPDATE_REQUESTED',
            title: 'TMS re-attempt update requested',
            detail: `POST /v1/shipments/${shipment.awb}/reattempt`,
            timestamp: new Date().toISOString(),
            actor: 'AI',
          });
          tmsResult = await tmsClient.scheduleReattempt(
            shipment.awb,
            targetDate,
            check.normalizedSlot,
            `Customer confirmed via ${detectedLang}`,
            conv.tmsApiKeyOverride,
          );
          if (tmsResult.verified) {
            shipment.shipmentStatus = 'REATTEMPT_SCHEDULED';
            shipment.nextAttemptDate = targetDate;
            shipment.nextAttemptSlot = check.normalizedSlot;
            shipment.conversationStatus = 'RESOLVED';
            shipment.aiResolution = 'REATTEMPT_SCHEDULED';
            conv.status = 'RESOLVED';
            conv.outcome = 'REATTEMPT_SCHEDULED';
            conv.resolvedAt = new Date().toISOString();
            finalReplyText = `Confirmed with TMS! Your ${shipment.brand} order (${shipment.awb}) is rescheduled for ${targetDate} (${check.normalizedSlot}).`;
            store.addTimeline({
              awb: shipment.awb,
              eventType: 'SHIPMENT_RESCUED',
              title: 'Shipment rescued · TMS confirmed',
              detail: `Idempotency-Key verified · ${targetDate} (${check.normalizedSlot})`,
              timestamp: new Date().toISOString(),
              actor: 'TMS',
            });
          } else {
            finalOutcome = 'PENDING_CUSTOMER_RESPONSE';
            finalReplyText = `I attempted to schedule ${targetDate} (${check.normalizedSlot}), but our delivery system could not verify it yet (${tmsResult.error || 'temporary error'}). An operator can confirm this shortly.`;
          }
        } else {
          // Local sandbox record (non-TMS_LIVE seed)
          shipment.shipmentStatus = 'REATTEMPT_SCHEDULED';
          shipment.nextAttemptDate = targetDate;
          shipment.nextAttemptSlot = check.normalizedSlot;
          shipment.conversationStatus = 'RESOLVED';
          shipment.aiResolution = 'REATTEMPT_SCHEDULED';
          conv.status = 'RESOLVED';
          conv.outcome = 'REATTEMPT_SCHEDULED';
          conv.resolvedAt = new Date().toISOString();
          finalReplyText = `Demo mode confirmation: Re-attempt scheduled locally for ${targetDate} (${check.normalizedSlot}). Sync a live TMS record to verify live write-back.`;
          store.addTimeline({
            awb: shipment.awb,
            eventType: 'SHIPMENT_RESCUED',
            title: 'Re-attempt scheduled (local seed)',
            detail: `${targetDate} (${check.normalizedSlot})`,
            timestamp: new Date().toISOString(),
            actor: 'AI',
          });
        }
      }
    } else if (finalOutcome === 'ADDRESS_UPDATED') {
      const addr = decision.extractedAddress || extractAddressFromText(text);
      const check = validateAddressInput(addr);
      if (!check.valid || !check.line1 || !addr.pincode || !addr.landmark || !addr.city) {
        finalOutcome = 'PENDING_CUSTOMER_RESPONSE';
        finalReplyText = `To update your delivery address accurately, please share: ${check.missing.join(', ')}.`;
      } else {
        if (shipment.source === 'TMS_LIVE' || conv.tmsApiKeyOverride) {
          tmsResult = await tmsClient.updateAddress(
            shipment.awb,
            check.line1,
            addr.landmark,
            addr.city,
            addr.pincode,
            conv.tmsApiKeyOverride,
          );
          if (tmsResult.verified) {
            shipment.shipmentStatus = 'ADDRESS_UPDATED';
            shipment.city = addr.city;
            shipment.pincode = addr.pincode;
            shipment.conversationStatus = 'RESOLVED';
            shipment.aiResolution = 'ADDRESS_UPDATED';
            conv.status = 'RESOLVED';
            conv.outcome = 'ADDRESS_UPDATED';
            conv.resolvedAt = new Date().toISOString();
            finalReplyText = `Address verified and updated in TMS for ${addr.city} (${addr.pincode}). Our courier will re-attempt delivery.`;
            store.addTimeline({
              awb: shipment.awb,
              eventType: 'ADDRESS_VALIDATED',
              title: 'Address validated & updated in TMS',
              detail: `Pincode ${addr.pincode} serviceable`,
              timestamp: new Date().toISOString(),
              actor: 'TMS',
            });
          } else {
            finalOutcome = 'PENDING_CUSTOMER_RESPONSE';
            finalReplyText = `I could not update the address yet: ${tmsResult.error || 'pincode not serviceable'}. Please share an alternate serviceable pincode or reply for human support.`;
          }
        } else {
          // Still check REAL TMS pincode serviceability even on seed shipments!
          const pinSvc = await tmsClient.checkPincodeServiceability(addr.pincode);
          if (pinSvc.verifiedFromTms && !pinSvc.serviceable) {
            finalOutcome = 'PENDING_CUSTOMER_RESPONSE';
            finalReplyText = `The TMS reports pincode ${addr.pincode} is currently not serviceable. Please share an alternate address or contact support.`;
          } else {
            shipment.shipmentStatus = 'ADDRESS_UPDATED';
            shipment.city = addr.city;
            shipment.pincode = addr.pincode;
            shipment.conversationStatus = 'RESOLVED';
            shipment.aiResolution = 'ADDRESS_UPDATED';
            conv.status = 'RESOLVED';
            conv.outcome = 'ADDRESS_UPDATED';
            conv.resolvedAt = new Date().toISOString();
            finalReplyText = pinSvc.verifiedFromTms
              ? `Pincode ${addr.pincode} passed live TMS serviceability verification. Demo shipment address updated locally.`
              : `Demo mode confirmation: Address fields validated (${addr.city} ${addr.pincode}) and recorded locally.`;
            store.addTimeline({
              awb: shipment.awb,
              eventType: 'ADDRESS_VALIDATED',
              title: 'Address validated',
              detail: `Pincode ${addr.pincode} checked`,
              timestamp: new Date().toISOString(),
              actor: 'AI',
            });
          }
        }
      }
    } else if (finalOutcome === 'SWITCH_TO_PREPAID') {
      if (shipment.source === 'TMS_LIVE' || conv.tmsApiKeyOverride) {
        tmsResult = await tmsClient.switchToPrepaid(shipment.awb, conv.tmsApiKeyOverride);
        const link = tmsResult.shipment?.payment_link || `https://pay.dellivery.in/prepaid/${shipment.awb}`;
        if (tmsResult.verified) {
          shipment.paymentMode = 'PREPAID';
          shipment.paymentLink = link;
          shipment.shipmentStatus = 'PREPAID_LINK_SENT';
          shipment.conversationStatus = 'RESOLVED';
          shipment.aiResolution = 'SWITCH_TO_PREPAID';
          conv.status = 'RESOLVED';
          conv.outcome = 'SWITCH_TO_PREPAID';
          conv.resolvedAt = new Date().toISOString();
          finalReplyText = `Confirmed in TMS! Complete your prepaid payment using this link: ${link}`;
          store.addTimeline({
            awb: shipment.awb,
            eventType: 'PAYMENT_LINK_GENERATED',
            title: 'Switched to prepaid · TMS verified',
            detail: 'Payment link sent to customer',
            timestamp: new Date().toISOString(),
            actor: 'TMS',
          });
        } else {
          finalOutcome = 'PENDING_CUSTOMER_RESPONSE';
          finalReplyText = `I couldn't verify the prepaid switch with the TMS right now (${tmsResult.error || 'temporary error'}). I will notify our team.`;
        }
      } else {
        const link = `https://pay.dellivery.in/prepaid/${shipment.awb}`;
        shipment.paymentMode = 'PREPAID';
        shipment.paymentLink = link;
        shipment.shipmentStatus = 'PREPAID_LINK_SENT';
        shipment.conversationStatus = 'RESOLVED';
        shipment.aiResolution = 'SWITCH_TO_PREPAID';
        conv.status = 'RESOLVED';
        conv.outcome = 'SWITCH_TO_PREPAID';
        conv.resolvedAt = new Date().toISOString();
        finalReplyText = `Demo mode confirmation: Prepaid switch recorded. Sample link: ${link}`;
        store.addTimeline({
          awb: shipment.awb,
          eventType: 'PAYMENT_LINK_GENERATED',
          title: 'Prepaid payment link prepared (local seed)',
          detail: shipment.awb,
          timestamp: new Date().toISOString(),
          actor: 'AI',
        });
      }
    } else if (finalOutcome === 'RTO_CONFIRMED') {
      const rtoReason = decision.rtoReason || 'CUSTOMER_REFUSED';
      if (shipment.source === 'TMS_LIVE' || conv.tmsApiKeyOverride) {
        tmsResult = await tmsClient.markRto(shipment.awb, rtoReason, conv.tmsApiKeyOverride);
        if (tmsResult.verified) {
          shipment.shipmentStatus = 'RTO_CONFIRMED';
          shipment.conversationStatus = 'RESOLVED';
          shipment.aiResolution = 'RTO_CONFIRMED';
          conv.status = 'RESOLVED';
          conv.outcome = 'RTO_CONFIRMED';
          conv.resolvedAt = new Date().toISOString();
          finalReplyText = `Confirmed with TMS: Order ${shipment.awb} has been marked for Return to Origin (RTO).`;
          store.addTimeline({
            awb: shipment.awb,
            eventType: 'RTO_CONFIRMED',
            title: 'RTO confirmed in TMS',
            detail: `Reason: ${rtoReason}`,
            timestamp: new Date().toISOString(),
            actor: 'TMS',
          });
        } else {
          finalOutcome = 'PENDING_CUSTOMER_RESPONSE';
          finalReplyText = `I couldn't confirm RTO in the delivery system yet (${tmsResult.error || 'temporary error'}). Our team will follow up.`;
        }
      } else {
        shipment.shipmentStatus = 'RTO_CONFIRMED';
        shipment.conversationStatus = 'RESOLVED';
        shipment.aiResolution = 'RTO_CONFIRMED';
        conv.status = 'RESOLVED';
        conv.outcome = 'RTO_CONFIRMED';
        conv.resolvedAt = new Date().toISOString();
        finalReplyText = `Demo mode confirmation: Order ${shipment.awb} marked for Return to Origin (RTO) locally.`;
        store.addTimeline({
          awb: shipment.awb,
          eventType: 'RTO_CONFIRMED',
          title: 'RTO confirmed (local seed)',
          detail: rtoReason,
          timestamp: new Date().toISOString(),
          actor: 'AI',
        });
      }
    }
  }

  shipment.lastUpdated = new Date().toISOString();
  conv.outcome = finalOutcome;
  conv.lastMessageAt = shipment.lastUpdated;

  const aiMsg: ChatMessage = {
    id: `msg-${Date.now()}-ai`,
    conversationId,
    sender: 'AI',
    text: finalReplyText,
    language: detectedLang,
    timestamp: new Date().toISOString(),
    deliveryStatus: 'DELIVERED',
    intent: finalOutcome,
    actionTriggered: finalOutcome !== 'PENDING_CUSTOMER_RESPONSE' ? finalOutcome : undefined,
    tmsVerified: tmsResult?.verified,
    tokensUsed: decision.tokensUsed,
    costInr: decision.costInr,
  };
  store.db.messages.push(aiMsg);
  store.schedulePersist();

  return { conversation: conv, shipment, addedMessages: [incomingMsg, aiMsg], tmsResult };
}
