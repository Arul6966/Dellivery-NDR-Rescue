import { GoogleGenAI } from '@google/genai';
import {
  detectLanguage,
  extractAddressFromText,
  getValidReattemptDates,
  isAbusiveMessage,
  isStopOptOut,
  sanitizeTextForPrompt,
  validateAddressInput,
  validateReattemptDateAndSlot,
} from '../src/lib/ndrRules';
import type { BrandConfig, ChatMessage, DeliverySlot, NdrReason, OutcomeType, ShipmentRecord, SupportedLanguage } from '../src/types/ndr';

export interface AgentDecision {
  replyText: string;
  detectedLanguage: SupportedLanguage;
  intent: OutcomeType;
  confidence: number;
  reasoning: string;
  extractedDate?: string;
  extractedSlot?: DeliverySlot;
  extractedAddress?: {
    houseNumber?: string;
    street?: string;
    landmark?: string;
    city?: string;
    pincode?: string;
  };
  rtoReason?: string;
  tokensUsed: number;
  costInr: number;
  modelUsed: string;
  source: 'GEMINI_LIVE' | 'RULE_GUARD';
}

const modelCooldownUntil = new Map<string, number>();

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getGeminiModelName(): string {
  const envModel = process.env.GEMINI_MODEL?.trim();
  // Require a valid Gemini model ID and block deprecated names (prevents misconfigured secrets breaking calls or leaking)
  if (
    !envModel ||
    !/^gemini-[a-z0-9.-]+$/i.test(envModel) ||
    envModel.length > 64 ||
    /gemini-1\.5|gemini-2\.0|gemini-pro$/i.test(envModel)
  ) {
    return 'gemini-helium';
  }
  return envModel;
}

const DECISION_SCHEMA = {
  type: 'object',
  properties: {
    replyText: { type: 'string', description: 'Polite, concise customer-facing message in the exact same language and script as the customer.' },
    detectedLanguage: { type: 'string', enum: ['en', 'hi', 'hinglish', 'ta'] },
    intent: {
      type: 'string',
      enum: [
        'REATTEMPT_SCHEDULED',
        'ADDRESS_UPDATED',
        'SWITCH_TO_PREPAID',
        'RTO_CONFIRMED',
        'CUSTOMER_OPTED_OUT',
        'HUMAN_TAKEOVER',
        'PENDING_CUSTOMER_RESPONSE',
      ],
    },
    confidence: { type: 'number' },
    reasoning: { type: 'string' },
    extractedDate: { type: 'string', description: 'YYYY-MM-DD from valid dates if scheduling reattempt.' },
    extractedSlot: { type: 'string', enum: ['morning', 'afternoon', 'evening'] },
    houseNumber: { type: 'string' },
    street: { type: 'string' },
    landmark: { type: 'string' },
    city: { type: 'string' },
    pincode: { type: 'string' },
    rtoReason: { type: 'string' },
  },
  required: ['replyText', 'detectedLanguage', 'intent', 'confidence', 'reasoning'],
};

export function deterministicClassifyTurn(
  customerMessage: string,
  shipment: ShipmentRecord,
  validDates: string[],
): AgentDecision {
  const lang = detectLanguage(customerMessage);
  const lower = customerMessage.toLowerCase();

  if (isStopOptOut(customerMessage)) {
    const replies: Record<SupportedLanguage, string> = {
      en: 'Understood. You have been opted out from further delivery messages for this shipment.',
      hi: 'ठीक है। आपको इस ऑर्डर के लिए अब और डिलीवरी संदेश नहीं भेजे जाएंगे।',
      hinglish: 'Theek hai, aapko is order ke liye aage koi message nahi bheja jayega. Aap opt-out ho gaye hain.',
      ta: 'சரி, இந்த ஆர்டருக்கான டெலிவரி செய்திகள் இனி அனுப்பப்படாது.',
    };
    return {
      replyText: replies[lang],
      detectedLanguage: lang,
      intent: 'CUSTOMER_OPTED_OUT',
      confidence: 1,
      reasoning: 'Explicit STOP/opt-out keyword detected.',
      tokensUsed: 0,
      costInr: 0,
      modelUsed: 'rule-guard',
      source: 'RULE_GUARD',
    };
  }

  if (isAbusiveMessage(customerMessage)) {
    const replies: Record<SupportedLanguage, string> = {
      en: 'I understand your frustration. I am closing this automated chat politely and escalating your concern to our support team.',
      hi: 'आपकी असुविधा के लिए खेद है। मैं यह स्वचालित चैट विनम्रतापूर्वक बंद कर रहा हूँ और हमारी सपोर्ट टीम को सूचित कर रहा हूँ।',
      hinglish: 'Aapki inconvenience ke liye sorry. Main yeh chat politely close kar raha hoon aur support team ko escalate kar raha hoon.',
      ta: 'உங்கள் சிரமத்திற்கு வருந்துகிறோம். இந்த உரையாடலை முடித்து ஆதரவு குழுவிற்கு மாற்றுகிறோம்.',
    };
    return {
      replyText: replies[lang],
      detectedLanguage: lang,
      intent: 'HUMAN_TAKEOVER',
      confidence: 0.99,
      reasoning: 'Abusive language detected; politely closed and escalated to human team.',
      tokensUsed: 0,
      costInr: 0,
      modelUsed: 'rule-guard',
      source: 'RULE_GUARD',
    };
  }

  if (/\b(human|agent|executive|manager|call me|support person)\b/i.test(lower)) {
    return {
      replyText: lang === 'ta'
        ? 'உங்கள் கோரிக்கை எங்கள் வாடிக்கையாளர் சேவை பிரதிநிதிக்கு மாற்றப்பட்டுள்ளது.'
        : lang === 'hi'
        ? 'मैं आपकी बातचीत हमारे सपोर्ट प्रतिनिधि को ट्रांसफर कर रहा हूँ।'
        : 'I have escalated this conversation to a live operations specialist who will assist you shortly.',
      detectedLanguage: lang,
      intent: 'HUMAN_TAKEOVER',
      confidence: 0.95,
      reasoning: 'Customer explicitly requested human assistance.',
      tokensUsed: 0,
      costInr: 0,
      modelUsed: 'rule-guard',
      source: 'RULE_GUARD',
    };
  }

  if (/\b(prepaid|payment link|online pay|upi|pay online|card|gpay|phonepe)\b/i.test(lower) || shipment.reasonCode === 'COD_NOT_READY' && /\b(yes|haan|ok|send|sure|ஆமாம்|हां)\b/i.test(lower)) {
    return {
      replyText: lang === 'ta'
        ? 'நன்றி! ஆன்லைன் (Prepaid) கட்டண இணைப்பை உருவாக்க TMS-ல் சரிபார்க்கிறேன்.'
        : lang === 'hi'
        ? 'धन्यवाद! मैं आपके लिए प्रीपेड भुगतान लिंक जनरेट कर रहा हूँ।'
        : lang === 'hinglish'
        ? 'Great! Main aapke liye secure prepaid payment link TMS se generate kar raha hoon.'
        : 'Checking with our delivery system to generate your prepaid payment link now.',
      detectedLanguage: lang,
      intent: 'SWITCH_TO_PREPAID',
      confidence: 0.92,
      reasoning: 'Customer accepted or requested switching from COD to prepaid.',
      tokensUsed: 0,
      costInr: 0,
      modelUsed: 'rule-guard',
      source: 'RULE_GUARD',
    };
  }

  if (/\b(cancel|don'?t want|not ordered|never ordered|return it|rto|refuse|nahi chahiye|mat bhejo|வேண்டாம்|रद्द|ऑर्डर नहीं)\b/i.test(lower)) {
    return {
      replyText: lang === 'ta'
        ? 'புரிந்தது. இந்த ஆர்டரை RTO ஆக உறுதிப்படுத்த TMS-ல் புதுப்பிக்கிறேன்.'
        : lang === 'hi'
        ? 'समझ गया। मैं इस ऑर्डर को RTO (रिटर्न) के लिए अपडेट कर रहा हूँ।'
        : lang === 'hinglish'
        ? 'Samajh gaya. Main is order ko Return to Origin (RTO) ke liye mark kar raha hoon.'
        : 'Understood. I will confirm Return to Origin (RTO) with our delivery system.',
      detectedLanguage: lang,
      intent: 'RTO_CONFIRMED',
      confidence: 0.91,
      reasoning: 'Customer refused shipment or reported not placing the order.',
      rtoReason: shipment.reasonCode === 'CUSTOMER_NOT_ORDERED' ? 'CUSTOMER_NOT_ORDERED' : 'CUSTOMER_REFUSED',
      tokensUsed: 0,
      costInr: 0,
      modelUsed: 'rule-guard',
      source: 'RULE_GUARD',
    };
  }

  // Check address update
  const addr = extractAddressFromText(customerMessage);
  if (addr.pincode || (shipment.reasonCode === 'ADDRESS_ISSUE' && (addr.landmark || addr.houseNumber))) {
    const check = validateAddressInput(addr);
    if (check.valid) {
      return {
        replyText: `Validating pincode ${addr.pincode} with the delivery network before updating your address.`,
        detectedLanguage: lang,
        intent: 'ADDRESS_UPDATED',
        confidence: 0.93,
        reasoning: 'Complete address with pincode extracted from customer message.',
        extractedAddress: addr,
        tokensUsed: 0,
        costInr: 0,
        modelUsed: 'rule-guard',
        source: 'RULE_GUARD',
      };
    }
    return {
      replyText: lang === 'ta'
        ? `முகவரியை புதுப்பிக்க இன்னும் சில விவரங்கள் தேவை: ${check.missing.join(', ')}.`
        : `To update your delivery address safely, please also provide: ${check.missing.join(', ')}.`,
      detectedLanguage: lang,
      intent: 'PENDING_CUSTOMER_RESPONSE',
      confidence: 0.85,
      reasoning: `Incomplete address; missing ${check.missing.join(', ')}.`,
      extractedAddress: addr,
      tokensUsed: 0,
      costInr: 0,
      modelUsed: 'rule-guard',
      source: 'RULE_GUARD',
    };
  }

  // Check re-attempt slot + date
  const slot: DeliverySlot | undefined = /\b(morning|subah|am|காலை|सुबह)\b/i.test(lower)
    ? 'morning'
    : /\b(afternoon|dopahar|மதியம்|दोपहर)\b/i.test(lower)
    ? 'afternoon'
    : /\b(evening|shaam|pm|மாலை|शाम)\b/i.test(lower)
    ? 'evening'
    : undefined;

  const isoDate = customerMessage.match(/\b(202\d-\d{2}-\d{2})\b/)?.[1];
  const wantsReschedule = Boolean(isoDate || slot || /\b(tomorrow|kal|aaj|today|reschedule|re-?attempt|deliver|நாளை|இன்று|कल|आज)\b/i.test(lower));
  if (wantsReschedule) {
    let chosenDate = isoDate || (/\b(today|aaj|இன்று|आज)\b/i.test(lower) ? validDates[0] : validDates[1] || validDates[0]);
    if (chosenDate && !validDates.includes(chosenDate)) {
      const check = validateReattemptDateAndSlot(chosenDate, slot || 'morning');
      if (!check.valid) {
        return {
          replyText: `${check.reason} Please choose a slot from: ${validDates.join(', ')}.`,
          detectedLanguage: lang,
          intent: 'PENDING_CUSTOMER_RESPONSE',
          confidence: 0.86,
          reasoning: check.reason || 'Invalid date requested.',
          tokensUsed: 0,
          costInr: 0,
          modelUsed: 'rule-guard',
          source: 'RULE_GUARD',
        };
      }
    }
    return {
      replyText: `Scheduling your re-attempt for ${chosenDate} (${slot || 'morning'}) and verifying with TMS.`,
      detectedLanguage: lang,
      intent: 'REATTEMPT_SCHEDULED',
      confidence: 0.9,
      reasoning: 'Customer requested re-attempt delivery slot.',
      extractedDate: chosenDate,
      extractedSlot: slot || 'morning',
      tokensUsed: 0,
      costInr: 0,
      modelUsed: 'rule-guard',
      source: 'RULE_GUARD',
    };
  }

  return {
    replyText: lang === 'ta'
      ? `நன்றி. ${validDates[0]} அன்று காலை, மதியம் அல்லது மாலை டெலிவரி செய்யலாமா?`
      : lang === 'hi'
      ? `धन्यवाद। क्या आप ${validDates[0]} को सुबह, दोपहर या शाम की डिलीवरी चाहते हैं?`
      : lang === 'hinglish'
      ? `Thank you! Kya hum ${validDates[0]} ko morning, afternoon ya evening slot mein re-attempt schedule karein?`
      : `Could you please confirm your preferred delivery slot (${validDates.join(', ')} — morning, afternoon, or evening), or reply STOP to opt out?`,
    detectedLanguage: lang,
    intent: 'PENDING_CUSTOMER_RESPONSE',
    confidence: 0.65,
    reasoning: 'Message ambiguous; requesting explicit slot or action.',
    tokensUsed: 0,
    costInr: 0,
    modelUsed: 'rule-guard',
    source: 'RULE_GUARD',
  };
}

export async function runGeminiNdrTurn(params: {
  customerMessage: string;
  history: ChatMessage[];
  shipment: ShipmentRecord;
  brand?: BrandConfig;
}): Promise<AgentDecision> {
  const { customerMessage, history, shipment, brand } = params;
  const validDates = getValidReattemptDates();

  // Safety guardrails run deterministically BEFORE calling Gemini!
  if (isStopOptOut(customerMessage) || isAbusiveMessage(customerMessage)) {
    return deterministicClassifyTurn(customerMessage, shipment, validDates);
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }

  const model = getGeminiModelName();
  // Strictly redact any PII before constructing prompt
  const sanitizedMsg = sanitizeTextForPrompt(customerMessage);
  const sanitizedHistory = history
    .slice(-8)
    .map((m) => `${m.sender}: ${sanitizeTextForPrompt(m.text)}`)
    .join('\n');

  const systemInstruction = `You are Dellivery NDR Rescue, a polite multilingual logistics recovery assistant for ${shipment.brand}.
Rules (MANDATORY):
1. Detect the customer's language (en, hi, hinglish, or ta) and reply in the EXACT SAME language and script (use native Tamil script for Tamil, Devanagari for Hindi).
2. Never promise refunds, discounts, or free delivery.
3. Never invent or confirm a reschedule, address update, or payment link BEFORE the backend TMS verifies it — phrase pending actions carefully (e.g., "I am checking with our delivery system to schedule...").
4. Never argue with upset customers; escalate to HUMAN_TAKEOVER if needed.
5. Re-attempt dates must strictly be one of: ${validDates.join(', ')} (never Sunday). Slots: morning, afternoon, evening.
6. Address updates require houseNumber, street, landmark, city, and valid 6-digit pincode. If anything is missing, set intent to PENDING_CUSTOMER_RESPONSE and ask politely.
7. Allowed actions for brand ${shipment.brand}: ${(brand?.allowedActions ?? ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'SWITCH_TO_PREPAID', 'RTO_CONFIRMED']).join(', ')}.
8. Communication tone: ${brand?.tone ?? 'friendly'}.
9. Never repeat full phone numbers or addresses.`;

  const prompt = `Shipment context (PII redacted):
- AWB: ${shipment.awb}
- Reason: ${shipment.reasonCode}
- Courier remark: ${shipment.courierRemark}
- Payment mode: ${shipment.paymentMode} (COD amount: ₹${shipment.codAmount})
- Attempt number: ${shipment.attemptNo}
- City: ${shipment.city}

Recent conversation:
${sanitizedHistory || '(No prior messages)'}

Latest customer message:
"${sanitizedMsg}"

Analyze intent, extract any structured fields (date/slot/address/rtoReason), and produce the JSON response.`;

  const now = Date.now();
  const baseCandidates = Array.from(new Set([model, 'gemini-3.5-flash-lite']));
  const readyCandidates = baseCandidates.filter((c) => (modelCooldownUntil.get(c) ?? 0) <= now);
  const candidates = readyCandidates.length ? readyCandidates : baseCandidates;
  let rawText = '';
  let activeModel = model;
  let lastErr: unknown = null;

  for (const candidate of candidates) {
    const thinkingLevel = candidate === 'gemini-3.5-flash-lite' ? 'minimal' : 'low';
    try {
      const interaction = await ai.interactions.create(
        {
          model: candidate,
          input: prompt,
          system_instruction: systemInstruction,
          store: false,
          generation_config: { thinking_level: thinkingLevel },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: DECISION_SCHEMA,
          },
        },
        { timeout: 10000, maxRetries: 0 } as Record<string, unknown>,
      );
      const text = interaction.output_text?.trim();
      if (text) {
        modelCooldownUntil.delete(candidate);
        rawText = text;
        activeModel = candidate;
        break;
      }
      lastErr = new Error(`Model ${candidate} returned an empty response.`);
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = status === 503 || status === 429 || status === 500 || status === 504 || /timeout|aborted|high demand|overloaded/i.test(msg);
      if (!isTransient) {
        throw err;
      }
      modelCooldownUntil.set(candidate, Date.now() + 60_000);
    }
  }

  if (!rawText) {
    throw lastErr instanceof Error ? lastErr : new Error('Gemini returned an empty response.');
  }
  const parsed = JSON.parse(rawText) as {
    replyText: string;
    detectedLanguage: SupportedLanguage;
    intent: OutcomeType;
    confidence: number;
    reasoning: string;
    extractedDate?: string;
    extractedSlot?: DeliverySlot;
    houseNumber?: string;
    street?: string;
    landmark?: string;
    city?: string;
    pincode?: string;
    rtoReason?: string;
  };

  // Approximate token & INR cost calculation based on model tier
  const estimatedTokens = Math.ceil((prompt.length + rawText.length) / 3.8);
  const per1kRate = activeModel === 'gemini-3.5-flash-lite' ? 0.05 : 0.08;
  const baseFee = activeModel === 'gemini-3.5-flash-lite' ? 0.18 : 0.35;
  const estimatedCostInr = Number(((estimatedTokens / 1000) * per1kRate + baseFee).toFixed(2));

  return {
    replyText: parsed.replyText,
    detectedLanguage: parsed.detectedLanguage || detectLanguage(customerMessage),
    intent: parsed.intent || 'PENDING_CUSTOMER_RESPONSE',
    confidence: Math.min(1, Math.max(0, Number(parsed.confidence ?? 0.85))),
    reasoning: parsed.reasoning || 'Classified via Gemini.',
    extractedDate: parsed.extractedDate,
    extractedSlot: parsed.extractedSlot,
    extractedAddress: (parsed.houseNumber || parsed.street || parsed.landmark || parsed.pincode)
      ? {
          houseNumber: parsed.houseNumber,
          street: parsed.street,
          landmark: parsed.landmark,
          city: parsed.city || shipment.city,
          pincode: parsed.pincode,
        }
      : undefined,
    rtoReason: parsed.rtoReason,
    tokensUsed: estimatedTokens,
    costInr: estimatedCostInr,
    modelUsed: activeModel,
    source: 'GEMINI_LIVE',
  };
}
