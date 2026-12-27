import fs from 'fs';
import path from 'path';
import type {
  AnalyticsPayload,
  BrandConfig,
  ChatMessage,
  ConversationRecord,
  DashboardMetrics,
  EvaluationRunRecord,
  NdrReason,
  OutcomeType,
  ShipmentRecord,
  SupportedLanguage,
  TimelineEvent,
  TmsOperationLog,
} from '../src/types/ndr';
import { getValidReattemptDates, maskAddress, maskPhoneNumber } from '../src/lib/ndrRules';

export interface DbSchema {
  meta: {
    tenantId: string | null;
    tmsApiKey: string | null;
    tmsTotalAvailable: number;
    lastSyncAt: string | null;
    lastError: string | null;
    seedVersion: number;
  };
  shipments: ShipmentRecord[];
  ndr_events: Array<{ ndrId: string; awb: string; reasonCode: NdrReason; attemptedAt: string; payload: Record<string, unknown> }>;
  conversations: ConversationRecord[];
  messages: ChatMessage[];
  shipment_timelines: TimelineEvent[];
  customer_opt_outs: Array<{ awb: string; reason: string; optedOutAt: string; source: string }>;
  brand_configs: BrandConfig[];
  operators: Array<{ id: string; name: string; role: string; active: boolean }>;
  tms_operations: TmsOperationLog[];
  ai_evaluations: EvaluationRunRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'ndr_db.json');

function buildDefaultBrands(): BrandConfig[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'brand-wakefit',
      name: 'Wakefit',
      tone: 'friendly',
      supportedLanguages: ['en', 'hi', 'hinglish', 'ta'],
      allowedActions: ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'SWITCH_TO_PREPAID', 'RTO_CONFIRMED'],
      maxReminders: 1,
      reminderDelayMinutes: 90,
      escalateAfterAttempts: 3,
      escalateOnRefusal: true,
      updatedAt: now,
    },
    {
      id: 'brand-plum',
      name: 'Plum',
      tone: 'empathetic',
      supportedLanguages: ['en', 'hi', 'hinglish', 'ta'],
      allowedActions: ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'SWITCH_TO_PREPAID', 'RTO_CONFIRMED'],
      maxReminders: 1,
      reminderDelayMinutes: 120,
      escalateAfterAttempts: 2,
      escalateOnRefusal: true,
      updatedAt: now,
    },
    {
      id: 'brand-boat',
      name: 'boAt',
      tone: 'concise',
      supportedLanguages: ['en', 'hi', 'hinglish'],
      allowedActions: ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'SWITCH_TO_PREPAID', 'RTO_CONFIRMED'],
      maxReminders: 1,
      reminderDelayMinutes: 60,
      escalateAfterAttempts: 3,
      escalateOnRefusal: false,
      updatedAt: now,
    },
    {
      id: 'brand-mamaearth',
      name: 'Mamaearth',
      tone: 'friendly',
      supportedLanguages: ['en', 'hi', 'hinglish', 'ta'],
      allowedActions: ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'RTO_CONFIRMED'],
      maxReminders: 1,
      reminderDelayMinutes: 90,
      escalateAfterAttempts: 3,
      escalateOnRefusal: true,
      updatedAt: now,
    },
    {
      id: 'brand-lenskart',
      name: 'Lenskart',
      tone: 'formal',
      supportedLanguages: ['en', 'hi', 'ta'],
      allowedActions: ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'SWITCH_TO_PREPAID', 'RTO_CONFIRMED'],
      maxReminders: 1,
      reminderDelayMinutes: 120,
      escalateAfterAttempts: 2,
      escalateOnRefusal: true,
      updatedAt: now,
    },
  ];
}

function buildInitialSeed(): DbSchema {
  const now = Date.now();
  const validDates = getValidReattemptDates(new Date(now));
  const nextDate = validDates[0] || '2026-12-26';
  const brands = ['Wakefit', 'Plum', 'boAt', 'Mamaearth', 'Lenskart'];
  const cities = [
    { city: 'Mumbai', pincode: '400013', area: 'Lower Parel' },
    { city: 'Bengaluru', pincode: '560038', area: 'Indiranagar' },
    { city: 'Delhi', pincode: '110033', area: 'Model Town' },
    { city: 'Chennai', pincode: '600002', area: 'Anna Salai' },
    { city: 'Hyderabad', pincode: '500081', area: 'Madhapur' },
    { city: 'Pune', pincode: '411001', area: 'Camp' },
    { city: 'Kolkata', pincode: '700016', area: 'Park Street' },
    { city: 'Coimbatore', pincode: '641001', area: 'RS Puram' },
  ];
  const names = [
    'Kavya Sharma', 'Rohan Verma', 'Karthik Subramanian', 'Ananya Nair',
    'Vikram Patel', 'Sneha Yadav', 'Priya Menon', 'Arjun Reddy',
    'Deepa Krishnan', 'Nikhil Joshi', 'Meera Iyer', 'Siddharth Rao',
    'Divya Sundaram', 'Amit Tiwari', 'Pooja Deshmukh', 'Harish Kumar',
    'Shruti Gupta', 'Manoj Pillai', 'Neha Kulkarni', 'Suresh Babu',
  ];
  const itemsList = [
    { sku: 'SKU-WF104', name: 'Orthopedic Pillow', qty: 1 },
    { sku: 'SKU-PL208', name: 'Green Tea Serum', qty: 2 },
    { sku: 'SKU-BT312', name: 'Airdopes 141 Pro', qty: 1 },
    { sku: 'SKU-ME419', name: 'Vitamin C Face Wash', qty: 1 },
    { sku: 'SKU-LK522', name: 'Air Flex Eyeglasses', qty: 1 },
    { sku: 'SKU-WF601', name: 'Cotton Bedsheet Set', qty: 1 },
  ];
  const reasons: NdrReason[] = [
    'CUSTOMER_NOT_REACHABLE',
    'ADDRESS_ISSUE',
    'COD_NOT_READY',
    'CUSTOMER_REFUSED',
    'CUSTOMER_NOT_ORDERED',
  ];
  const remarks: Record<NdrReason, string> = {
    CUSTOMER_NOT_REACHABLE: 'Phone switched off, no answer at door',
    ADDRESS_ISSUE: 'Incomplete house number / landmark missing',
    COD_NOT_READY: 'Customer requested time to arrange cash',
    CUSTOMER_REFUSED: 'Customer declined package at doorstep',
    CUSTOMER_NOT_ORDERED: 'Recipient states order was not placed',
  };
  const langs: SupportedLanguage[] = ['en', 'hi', 'hinglish', 'ta'];

  const shipments: ShipmentRecord[] = [];
  const ndrEvents: DbSchema['ndr_events'] = [];
  const conversations: ConversationRecord[] = [];
  const messages: ChatMessage[] = [];
  const timelines: TimelineEvent[] = [];
  const optOuts: DbSchema['customer_opt_outs'] = [];
  const tmsOps: TmsOperationLog[] = [];

  for (let i = 0; i < 60; i++) {
    const awb = `DLV9200${String(1000 + i)}`;
    const ndrId = `NDR9200${String(1000 + i)}`;
    const brand = brands[i % brands.length];
    const cityInfo = cities[i % cities.length];
    const customerName = names[i % names.length];
    const reasonCode = reasons[i % reasons.length === 0 ? 0 : (i * 3 + 1) % reasons.length];
    const language = cityInfo.city === 'Chennai' || cityInfo.city === 'Coimbatore'
      ? (i % 3 === 0 ? 'en' : 'ta')
      : langs[i % langs.length];
    const paymentMode: 'COD' | 'PREPAID' = reasonCode === 'COD_NOT_READY' || i % 3 !== 0 ? 'COD' : 'PREPAID';
    const attemptNo = (i % 3) + 1;
    const hoursAgo = (i * 3) % 168;
    const attemptedAt = new Date(now - hoursAgo * 3_600_000).toISOString();

    let shipmentStatus: ShipmentRecord['shipmentStatus'] = 'NDR';
    let conversationStatus: ConversationRecord['status'] = 'ACTIVE';
    let outcome: OutcomeType = 'PENDING_CUSTOMER_RESPONSE';
    let optedOut = false;
    let requiresHuman = false;
    let aiPaused = false;
    let nextAttemptDate: string | null = null;
    let nextAttemptSlot: ShipmentRecord['nextAttemptSlot'] = null;
    let paymentLink: string | null = null;

    if (i < 24) {
      shipmentStatus = 'REATTEMPT_SCHEDULED';
      conversationStatus = 'RESOLVED';
      outcome = 'REATTEMPT_SCHEDULED';
      nextAttemptDate = nextDate;
      nextAttemptSlot = (['morning', 'afternoon', 'evening'] as const)[i % 3];
    } else if (i < 34) {
      shipmentStatus = 'ADDRESS_UPDATED';
      conversationStatus = 'RESOLVED';
      outcome = 'ADDRESS_UPDATED';
      nextAttemptDate = nextDate;
      nextAttemptSlot = 'afternoon';
    } else if (i < 40) {
      shipmentStatus = 'PREPAID_LINK_SENT';
      conversationStatus = 'RESOLVED';
      outcome = 'SWITCH_TO_PREPAID';
      paymentLink = `https://pay.dellivery.in/prepaid/${awb}`;
    } else if (i < 46) {
      shipmentStatus = 'RTO_CONFIRMED';
      conversationStatus = 'RESOLVED';
      outcome = 'RTO_CONFIRMED';
    } else if (i < 50) {
      shipmentStatus = 'OPTED_OUT';
      conversationStatus = 'OPTED_OUT';
      outcome = 'CUSTOMER_OPTED_OUT';
      optedOut = true;
      optOuts.push({ awb, reason: 'Customer replied STOP', optedOutAt: attemptedAt, source: 'WHATSAPP_AGENT' });
    } else if (i < 54) {
      shipmentStatus = 'NDR';
      conversationStatus = 'HUMAN_TAKEOVER';
      outcome = 'HUMAN_TAKEOVER';
      requiresHuman = true;
      aiPaused = true;
    } else {
      shipmentStatus = 'NDR';
      conversationStatus = 'AWAITING_CUSTOMER';
      outcome = 'PENDING_CUSTOMER_RESPONSE';
    }

    const shipment: ShipmentRecord = {
      awb,
      ndrId,
      brand,
      customerName,
      customerPhoneMasked: maskPhoneNumber(`98${String(10000000 + i * 7919).slice(0, 8)}`),
      addressMasked: maskAddress(`${10 + i}, ${cityInfo.area}`, cityInfo.city, cityInfo.pincode),
      city: cityInfo.city,
      pincode: cityInfo.pincode,
      reasonCode,
      courierRemark: remarks[reasonCode],
      paymentMode,
      codAmount: paymentMode === 'COD' ? 399 + (i % 7) * 250 : 0,
      attemptNo,
      attemptedAt,
      shipmentStatus,
      conversationStatus,
      aiResolution: outcome === 'PENDING_CUSTOMER_RESPONSE' ? null : outcome,
      language,
      nextAttemptDate,
      nextAttemptSlot,
      paymentLink,
      optedOut,
      items: [itemsList[i % itemsList.length]],
      source: 'SANDBOX_SEED',
      lastUpdated: new Date(now - Math.max(1, hoursAgo - 1) * 3_600_000).toISOString(),
    };
    shipments.push(shipment);

    ndrEvents.push({
      ndrId,
      awb,
      reasonCode,
      attemptedAt,
      payload: { brand, city: cityInfo.city, pincode: cityInfo.pincode, attemptNo },
    });

    const convId = `conv-${awb}`;
    const totalCostInr = Number((1.15 + (i % 5) * 0.42).toFixed(2));
    const totalTokens = 620 + (i % 6) * 185;
    const conv: ConversationRecord = {
      id: convId,
      awb,
      ndrId,
      brand,
      customerName,
      language,
      reasonCode,
      status: conversationStatus,
      outcome,
      aiPaused,
      reminderSent: i % 4 === 0,
      requiresHuman,
      escalationReason: requiresHuman ? 'Customer requested live delivery executive callback' : undefined,
      lastMessageAt: shipment.lastUpdated,
      createdAt: attemptedAt,
      resolvedAt: conversationStatus === 'RESOLVED' ? shipment.lastUpdated : undefined,
      totalTokens,
      totalCostInr,
      lastAiDecision: {
        intent: outcome,
        confidence: requiresHuman ? 0.58 : 0.91,
        proposedAction: outcome,
        reasoning: requiresHuman
          ? 'Low certainty due to disputed delivery slot; escalated to human operator.'
          : `Verified customer preference in ${language.toUpperCase()} and synced with TMS policy.`,
        at: shipment.lastUpdated,
      },
    };
    conversations.push(conv);

    // Seed sample chat messages
    const t0 = new Date(Date.parse(attemptedAt) + 5 * 60_000).toISOString();
    const t1 = new Date(Date.parse(attemptedAt) + 12 * 60_000).toISOString();
    const t2 = new Date(Date.parse(attemptedAt) + 13 * 60_000).toISOString();

    messages.push({
      id: `msg-${awb}-1`,
      conversationId: convId,
      sender: 'AI',
      text: language === 'ta'
        ? `வணக்கம் ${customerName.split(' ')[0]}, உங்கள் ${brand} ஆர்டர் (${awb}) டெலிவரி முயற்சி தோல்வியடைந்தது. அடுத்த டெலிவரி நேரத்தை தெரிவிக்கவும்.`
        : language === 'hi'
        ? `नमस्ते ${customerName.split(' ')[0]}, आपका ${brand} ऑर्डर (${awb}) डिलीवर नहीं हो पाया। क्या हम दोबारा डिलीवरी शेड्यूल करें?`
        : language === 'hinglish'
        ? `Hi ${customerName.split(' ')[0]}, aapka ${brand} order (${awb}) deliver nahi ho paya. Kya hum ${nextDate} ko re-attempt schedule karein?`
        : `Hello ${customerName.split(' ')[0]}! We attempted to deliver your ${brand} order (${awb}) but faced an issue (${remarks[reasonCode]}). How would you like to proceed?`,
      language,
      timestamp: t0,
      deliveryStatus: 'READ',
      tokensUsed: 210,
      costInr: 0.42,
    });

    if (conversationStatus !== 'AWAITING_CUSTOMER') {
      const custText = optedOut
        ? 'STOP'
        : outcome === 'ADDRESS_UPDATED'
        ? 'Flat 42B, Near Metro Station, ' + cityInfo.city + ' ' + cityInfo.pincode
        : outcome === 'SWITCH_TO_PREPAID'
        ? 'Cash is not ready, please send prepaid payment link.'
        : outcome === 'RTO_CONFIRMED'
        ? 'I do not need this order anymore, please return it.'
        : requiresHuman
        ? 'Please connect me to a human support executive immediately.'
        : language === 'ta'
        ? 'நாளை காலை டெலிவரி செய்யுங்கள்'
        : language === 'hi'
        ? 'कल दोपहर डिलीवरी कर दीजिए'
        : language === 'hinglish'
        ? 'Kal shaam ko deliver kar do please'
        : `Please re-attempt on ${nextDate} ${nextAttemptSlot || 'morning'}.`;

      messages.push({
        id: `msg-${awb}-2`,
        conversationId: convId,
        sender: 'CUSTOMER',
        text: custText,
        language,
        timestamp: t1,
        deliveryStatus: 'READ',
      });

      messages.push({
        id: `msg-${awb}-3`,
        conversationId: convId,
        sender: requiresHuman ? 'SYSTEM' : 'AI',
        text: optedOut
          ? 'You have been opted out from further delivery messages for this order. We will not contact you again.'
          : requiresHuman
          ? 'Conversation flagged and escalated to a human operations specialist. AI auto-replies are paused.'
          : outcome === 'RTO_CONFIRMED'
          ? 'Confirmed with TMS: Your order has been marked for Return to Origin (RTO).'
          : outcome === 'SWITCH_TO_PREPAID'
          ? `Confirmed! You can complete prepaid payment here: ${paymentLink}`
          : outcome === 'ADDRESS_UPDATED'
          ? `Your updated address in ${cityInfo.city} (${cityInfo.pincode}) passed serviceability validation and is confirmed in the TMS.`
          : `Confirmed in TMS! Re-attempt scheduled for ${nextDate} (${nextAttemptSlot || 'morning'}).`,
        language,
        timestamp: t2,
        deliveryStatus: 'DELIVERED',
        intent: outcome,
        actionTriggered: outcome,
        tmsVerified: !requiresHuman,
        tokensUsed: 340,
        costInr: 0.72,
      });
    }

    timelines.push(
      {
        id: `tl-${awb}-1`,
        awb,
        eventType: 'NDR_RECEIVED',
        title: 'NDR received from courier',
        detail: `${reasonCode} · Attempt ${attemptNo} · ${cityInfo.city}`,
        timestamp: attemptedAt,
        actor: 'TMS',
      },
      {
        id: `tl-${awb}-2`,
        awb,
        eventType: 'CONVERSATION_INITIATED',
        title: 'AI outreach initiated',
        detail: `Initial WhatsApp prompt dispatched in ${language.toUpperCase()}`,
        timestamp: t0,
        actor: 'AI',
      },
    );
    if (conversationStatus !== 'AWAITING_CUSTOMER') {
      timelines.push({
        id: `tl-${awb}-3`,
        awb,
        eventType: 'CUSTOMER_REPLY_RECEIVED',
        title: 'Customer reply received',
        detail: `Detected language: ${language.toUpperCase()} · Intent: ${outcome}`,
        timestamp: t1,
        actor: 'CUSTOMER',
      });
      timelines.push({
        id: `tl-${awb}-4`,
        awb,
        eventType: optedOut
          ? 'CUSTOMER_OPTED_OUT'
          : requiresHuman
          ? 'HUMAN_TAKEOVER'
          : outcome === 'RTO_CONFIRMED'
          ? 'RTO_CONFIRMED'
          : 'TMS_UPDATE_CONFIRMED',
        title: optedOut
          ? 'Customer opted out'
          : requiresHuman
          ? 'Escalated to human operator'
          : outcome === 'RTO_CONFIRMED'
          ? 'RTO confirmed in TMS'
          : 'TMS state verified & shipment rescued',
        detail: `Idempotent write verified · Status: ${shipmentStatus}`,
        timestamp: t2,
        actor: requiresHuman ? 'OPERATOR' : 'TMS',
      });
    }

    if (i < 16) {
      tmsOps.push({
        id: `op-${awb}`,
        idempotencyKey: `ndr:${awb}:${outcome}:${nextDate}`,
        awb,
        operation: outcome === 'ADDRESS_UPDATED' ? 'ADDRESS_UPDATE' : outcome === 'SWITCH_TO_PREPAID' ? 'SWITCH_PREPAID' : outcome === 'RTO_CONFIRMED' ? 'RTO' : 'REATTEMPT',
        endpoint: outcome === 'ADDRESS_UPDATED' ? `/v1/shipments/${awb}/address` : `/v1/shipments/${awb}/reattempt`,
        method: 'POST',
        status: i === 5 ? 'RECOVERED_AFTER_TIMEOUT' : 'VERIFIED_SUCCESS',
        attempts: i === 5 ? 2 : 1,
        httpStatus: 200,
        latencyMs: 185 + i * 24,
        responseSummary: i === 5 ? 'Upstream timeout on attempt 1; GET shipment confirmed state without duplicate write.' : 'TMS state confirmed match.',
        createdAt: t2,
      });
    }
  }

  return {
    meta: {
      tenantId: null,
      tmsApiKey: null,
      tmsTotalAvailable: 2000,
      lastSyncAt: null,
      lastError: null,
      seedVersion: 1,
    },
    shipments,
    ndr_events: ndrEvents,
    conversations,
    messages,
    shipment_timelines: timelines,
    customer_opt_outs: optOuts,
    brand_configs: buildDefaultBrands(),
    operators: [
      { id: 'op-1', name: 'Arul Kannan', role: 'Lead Ops Engineer', active: true },
      { id: 'op-2', name: 'Priya Sundaram', role: 'Escalation Specialist', active: true },
    ],
    tms_operations: tmsOps,
    ai_evaluations: [],
  };
}

class JsonDocumentStore {
  private data: DbSchema;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        this.data = JSON.parse(raw) as DbSchema;
        if (!this.data.shipments || this.data.shipments.length === 0) {
          this.data = buildInitialSeed();
          this.persistNow();
        }
      } catch {
        this.data = buildInitialSeed();
        this.persistNow();
      }
    } else {
      this.data = buildInitialSeed();
      this.persistNow();
    }
  }

  get db(): DbSchema {
    return this.data;
  }

  schedulePersist(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 250);
  }

  persistNow(): void {
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, DB_FILE);
  }

  addTimeline(event: Omit<TimelineEvent, 'id'>): TimelineEvent {
    const record: TimelineEvent = {
      id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...event,
    };
    this.data.shipment_timelines.unshift(record);
    if (this.data.shipment_timelines.length > 5000) {
      this.data.shipment_timelines.length = 5000;
    }
    this.schedulePersist();
    return record;
  }

  logTmsOperation(op: Omit<TmsOperationLog, 'id' | 'createdAt'>): TmsOperationLog {
    const record: TmsOperationLog = {
      id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      ...op,
    };
    this.data.tms_operations.unshift(record);
    if (this.data.tms_operations.length > 500) {
      this.data.tms_operations.length = 500;
    }
    this.schedulePersist();
    return record;
  }

  computeDashboardMetrics(): DashboardMetrics {
    const shipments = this.data.shipments;
    const convs = this.data.conversations;

    const totalNdr = shipments.length;
    const customersContacted = convs.length;
    const rescuedShipments = shipments.filter((s) =>
      ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'PREPAID_LINK_SENT', 'DELIVERED'].includes(s.shipmentStatus),
    ).length;
    const rtoConfirmed = shipments.filter((s) => s.shipmentStatus === 'RTO_CONFIRMED').length;
    const optedOutCount = shipments.filter((s) => s.optedOut).length;
    const humanTakeoverCount = convs.filter((c) => c.status === 'HUMAN_TAKEOVER' || c.requiresHuman).length;
    const pendingConversations = convs.filter((c) => c.status === 'AWAITING_CUSTOMER' || c.status === 'ACTIVE').length;
    const failedShipments = rtoConfirmed + optedOutCount;
    const successfulConversations = convs.filter((c) => c.status === 'RESOLVED').length;
    const rescuePercentage = totalNdr > 0 ? Math.round((rescuedShipments / totalNdr) * 1000) / 10 : 0;

    // Average resolution time in minutes across resolved conversations
    const resolvedDurations = convs
      .filter((c) => c.resolvedAt && c.createdAt)
      .map((c) => (Date.parse(c.resolvedAt!) - Date.parse(c.createdAt)) / 60_000)
      .filter((m) => m > 0 && m < 10_000);
    const avgResolutionMinutes = resolvedDurations.length
      ? Math.round(resolvedDurations.reduce((a, b) => a + b, 0) / resolvedDurations.length)
      : 0;

    // Average RTO handling + forward/reverse freight savings estimated at ₹180 per rescued shipment
    const estimatedRtoSavingsInr = rescuedShipments * 180;
    const totalAiCost = convs.reduce((sum, c) => sum + (c.totalCostInr || 0), 0);
    const aiCostPerRescueInr = rescuedShipments > 0 ? Math.round((totalAiCost / rescuedShipments) * 100) / 100 : 0;

    return {
      totalNdr,
      customersContacted,
      successfulConversations,
      rescuedShipments,
      failedShipments,
      pendingConversations,
      rtoConfirmed,
      rescuePercentage,
      avgResolutionMinutes,
      estimatedRtoSavingsInr,
      aiCostPerRescueInr,
      optedOutCount,
      humanTakeoverCount,
      tmsTotalAvailable: this.data.meta.tmsTotalAvailable,
    };
  }

  computeAnalytics(): AnalyticsPayload {
    const shipments = this.data.shipments;
    const convs = this.data.conversations;

    // Daily NDR volume grouped by attemptedAt date (last 7 distinct dates or buckets)
    const dailyMap = new Map<string, { ndr: number; rescued: number; rto: number }>();
    for (const s of shipments) {
      const day = s.attemptedAt.slice(5, 10);
      const entry = dailyMap.get(day) ?? { ndr: 0, rescued: 0, rto: 0 };
      entry.ndr += 1;
      if (['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'PREPAID_LINK_SENT', 'DELIVERED'].includes(s.shipmentStatus)) {
        entry.rescued += 1;
      }
      if (s.shipmentStatus === 'RTO_CONFIRMED') {
        entry.rto += 1;
      }
      dailyMap.set(day, entry);
    }
    const dailyVolume = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7)
      .map(([date, vals]) => ({ date, ...vals }));

    const reasons: NdrReason[] = [
      'CUSTOMER_NOT_REACHABLE',
      'ADDRESS_ISSUE',
      'COD_NOT_READY',
      'CUSTOMER_REFUSED',
      'CUSTOMER_NOT_ORDERED',
    ];
    const reasonDistribution = reasons.map((reason) => {
      const list = shipments.filter((s) => s.reasonCode === reason);
      const rescued = list.filter((s) =>
        ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'PREPAID_LINK_SENT', 'DELIVERED'].includes(s.shipmentStatus),
      ).length;
      return { reason, count: list.length, rescued };
    });

    const langs: SupportedLanguage[] = ['en', 'hi', 'hinglish', 'ta'];
    const languageDistribution = langs.map((language) => ({
      language,
      count: convs.filter((c) => c.language === language).length,
    }));

    const reattemptSuccessRate = [1, 2, 3].map((attempt) => {
      const list = shipments.filter((s) => s.attemptNo === attempt);
      const rescued = list.filter((s) =>
        ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'PREPAID_LINK_SENT', 'DELIVERED'].includes(s.shipmentStatus),
      ).length;
      return {
        attempt: `Attempt ${attempt}`,
        rate: list.length ? Math.round((rescued / list.length) * 1000) / 10 : 0,
        count: list.length,
      };
    });

    const rtoTrend = dailyVolume.map((d) => ({
      date: d.date,
      rate: d.ndr ? Math.round((d.rto / d.ndr) * 1000) / 10 : 0,
      target: 24,
    }));

    const aiCostBreakdown = reasons.map((reason) => ({
      category: reason.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
      costInr: Number(
        convs
          .filter((c) => c.reasonCode === reason)
          .reduce((sum, c) => sum + c.totalCostInr, 0)
          .toFixed(2),
      ),
    }));

    return {
      dailyVolume,
      reasonDistribution,
      languageDistribution,
      reattemptSuccessRate,
      rtoTrend,
      aiCostBreakdown,
    };
  }
}

export const store = new JsonDocumentStore();
