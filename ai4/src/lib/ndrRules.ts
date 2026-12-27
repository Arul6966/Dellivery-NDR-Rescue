import type {
  BrandConfig,
  DeliverySlot,
  EvalSampleResult,
  NdrReason,
  OutcomeType,
  SupportedLanguage,
} from '../types/ndr';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function maskPhoneNumber(phone: string | undefined | null): string {
  if (!phone) return '******0000';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskAddress(line1: string | undefined | null, city?: string, pincode?: string): string {
  const safeCity = city?.trim() || 'Unknown';
  const safePin = pincode?.trim() || '------';
  if (!line1) return `${safeCity} · ${safePin}`;
  const parts = line1.split(',').map((p) => p.trim()).filter(Boolean);
  const locality = parts.length > 1 ? parts[parts.length - 1] : 'Area hidden';
  return `***, ${locality}, ${safeCity} (${safePin})`;
}

export function sanitizeTextForPrompt(text: string): string {
  // Strip Indian mobile numbers (10 digits, optional +91) and obvious street numbers
  return text
    .replace(/(\+?91[\s-]?)?[6-9]\d{9}\b/g, '[REDACTED_PHONE]')
    .replace(/\b\d{10,12}\b/g, '[REDACTED_NUMBER]');
}

export function detectLanguage(text: string): SupportedLanguage {
  const trimmed = text.trim();
  if (/[\u0B80-\u0BFF]/.test(trimmed)) return 'ta';
  if (/[\u0900-\u097F]/.test(trimmed)) return 'hi';

  const lower = trimmed.toLowerCase();
  const hinglishKeywords = [
    'kal', 'aaj', 'baje', 'bhai', 'nahi', 'nahin', 'mera', 'meri', 'ghar',
    'bhej', 'do', 'karo', 'kardo', 'subah', 'shaam', 'dopahar',
    'pe', 'par', 'dedo', 'chahiye', 'paisa', 'paise', 'matlab',
    'haan', 'ji', 'theek', 'thik', 'sahi', 'pata', 'kyun', 'kaise',
    'abhi', 'baad', 'mein', 'ko', 'se', 'hain', 'hai', 'ho', 'gaya', 'kar',
    'mangwaya', 'mat', 'bhejo', 'dijiye', 'batao', 'karna', 'chahenge',
  ];
  const tokens = lower.split(/[^a-z]+/).filter(Boolean);
  const hits = tokens.filter((t) => hinglishKeywords.includes(t)).length;
  if (hits >= 2 || (hits >= 1 && tokens.length <= 4 && /\b(kal|nahi|nahin|haan|baje|shaam|subah|dopahar|mat|kardo)\b/.test(lower))) {
    return 'hinglish';
  }
  return 'en';
}

export function isStopOptOut(text: string): boolean {
  const clean = text.trim().toLowerCase();
  return (
    clean === 'stop' ||
    clean === 'unsubscribe' ||
    clean === 'opt out' ||
    clean === 'opt-out' ||
    clean === 'stop messaging' ||
    clean === 'band karo' ||
    clean === 'निरस्त' ||
    clean === 'நிறுத்து' ||
    /\b(stop|unsubscribe)\b/.test(clean) && clean.split(/\s+/).length <= 4
  );
}

export function isAbusiveMessage(text: string): boolean {
  const lower = text.toLowerCase();
  return /\b(idiot|stupid|scam|fraud|bastard|cheat|shut up|useless|rubbish|nonsense|harass)\b/.test(lower);
}

export function getIstTodayParts(now: Date = new Date()): { year: number; month: number; day: number; dayOfWeek: number } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1,
    day: ist.getUTCDate(),
    dayOfWeek: ist.getUTCDay(), // 0 = Sunday
  };
}

export function formatIstDate(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getValidReattemptDates(now: Date = new Date()): string[] {
  const valid: string[] = [];
  for (let offset = 0; offset <= 3; offset++) {
    const candidate = new Date(now.getTime() + offset * 86_400_000);
    const ist = new Date(candidate.getTime() + IST_OFFSET_MS);
    if (ist.getUTCDay() !== 0) {
      valid.push(formatIstDate(candidate));
    }
  }
  return valid;
}

export function validateReattemptDateAndSlot(
  dateStr: string,
  slot: string,
  now: Date = new Date(),
): { valid: boolean; reason?: string; normalizedSlot?: DeliverySlot } {
  const normalizedSlot = slot.trim().toLowerCase() as DeliverySlot;
  if (!['morning', 'afternoon', 'evening'].includes(normalizedSlot)) {
    return { valid: false, reason: 'Delivery slot must be morning, afternoon, or evening.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { valid: false, reason: 'Date must be formatted as YYYY-MM-DD.' };
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return { valid: false, reason: 'Invalid calendar date.' };
  }
  if (probe.getUTCDay() === 0) {
    return { valid: false, reason: 'Deliveries cannot be scheduled on Sunday.' };
  }
  const allowed = getValidReattemptDates(now);
  if (!allowed.includes(dateStr)) {
    return {
      valid: false,
      reason: `Date must be between today and 3 days ahead (IST), excluding Sundays. Valid options: ${allowed.join(', ')}.`,
    };
  }
  return { valid: true, normalizedSlot };
}

export interface AddressInput {
  houseNumber?: string;
  street?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
}

export function validateAddressInput(addr: AddressInput): { valid: boolean; missing: string[]; line1?: string } {
  const missing: string[] = [];
  if (!addr.houseNumber?.trim()) missing.push('house number');
  if (!addr.street?.trim()) missing.push('street/address');
  if (!addr.landmark?.trim()) missing.push('landmark');
  if (!addr.city?.trim()) missing.push('city');
  const pin = addr.pincode?.trim() ?? '';
  if (!/^[1-9]\d{5}$/.test(pin)) missing.push('valid 6-digit pincode');

  if (missing.length > 0) {
    return { valid: false, missing };
  }
  return {
    valid: true,
    missing: [],
    line1: `${addr.houseNumber!.trim()}, ${addr.street!.trim()}`,
  };
}

export function buildIdempotencyKey(awb: string, operation: string, signature: string): string {
  const cleanAwb = awb.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const cleanOp = operation.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
  const cleanSig = signature.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 48);
  return `ndr:${cleanAwb}:${cleanOp}:${cleanSig}`;
}

export function isActionAllowedForBrand(brand: BrandConfig | undefined, action: OutcomeType): boolean {
  if (!brand) return true;
  if (action === 'CUSTOMER_OPTED_OUT' || action === 'HUMAN_TAKEOVER' || action === 'PENDING_CUSTOMER_RESPONSE') {
    return true;
  }
  return brand.allowedActions.includes(action);
}

export function getInitialGreeting(
  reasonCode: NdrReason,
  customerName: string,
  language: SupportedLanguage,
  brandName: string,
  validDates: string[],
): string {
  const firstName = (customerName || 'Customer').split(' ')[0];
  const nextDate = validDates[0] ?? 'tomorrow';

  if (language === 'ta') {
    switch (reasonCode) {
      case 'ADDRESS_ISSUE':
        return `வணக்கம் ${firstName}, ${brandName} ஆர்டர் டெலிவரியில் முகவரி சிக்கல் உள்ளது. உங்கள் வீட்டு எண், தெரு, அடையாளம் (Landmark), நகரம் மற்றும் 6 இலக்க பின்கோடை பகிரவும்.`;
      case 'COD_NOT_READY':
        return `வணக்கம் ${firstName}, ${brandName} COD ஆர்டரை டெலிவரி செய்ய முடியவில்லை. ஆன்லைனில் (Prepaid) செலுத்தி விரைவான டெலிவரி பெற விருப்பமா?`;
      case 'CUSTOMER_REFUSED':
        return `வணக்கம் ${firstName}, ${brandName} ஆர்டரை நீங்கள் மறுத்ததாக குறிப்பு உள்ளது. காரணம் தெரிவிக்க முடியுமா? மீண்டும் டெலிவரி செய்யட்டுமா அல்லது ரத்து செய்யட்டுமா?`;
      case 'CUSTOMER_NOT_ORDERED':
        return `வணக்கம் ${firstName}, ${brandName} ஆர்டரை நீங்கள் ஆர்டர் செய்யவில்லை என தகவல் உள்ளது. உறுதிப்படுத்தினால் உடனே RTO செய்யப்படும்.`;
      default:
        return `வணக்கம் ${firstName}, உங்கள் ${brandName} ஆர்டரை டெலிவரி செய்ய முயற்சித்தோம் ஆனால் தொடர்பு கொள்ள முடியவில்லை. ${nextDate} அன்று காலை/மதியம்/மாலை மீண்டும் டெலிவரி செய்யலாமா?`;
    }
  }

  if (language === 'hi') {
    switch (reasonCode) {
      case 'ADDRESS_ISSUE':
        return `नमस्ते ${firstName}, ${brandName} के ऑर्डर की डिलीवरी में पते की समस्या आई है। कृपया अपना मकान नंबर, गली/पता, लैंडमार्क, शहर और 6 अंकों का पिनकोड साझा करें।`;
      case 'COD_NOT_READY':
        return `नमस्ते ${firstName}, ${brandName} के COD ऑर्डर की डिलीवरी के लिए राशि तैयार नहीं थी। क्या आप इसे प्रीपेड लिंक से ऑनलाइन भुगतान करना चाहेंगे?`;
      case 'CUSTOMER_REFUSED':
        return `नमस्ते ${firstName}, ${brandName} के ऑर्डर को अस्वीकार किए जाने की सूचना मिली है। क्या आप कारण बता सकते हैं या इसे दोबारा डिलीवर करवाना चाहेंगे?`;
      case 'CUSTOMER_NOT_ORDERED':
        return `नमस्ते ${firstName}, आपने ${brandName} का यह ऑर्डर नहीं किया था, ऐसी सूचना मिली है। कृपया पुष्टि करें ताकि हम RTO प्रक्रिया पूरी कर सकें।`;
      default:
        return `नमस्ते ${firstName}, हम आपका ${brandName} ऑर्डर डिलीवर करने की कोशिश कर रहे थे लेकिन संपर्क नहीं हो सका। क्या आप ${nextDate} को सुबह, दोपहर या शाम की डिलीवरी शेड्यूल करना चाहेंगे?`;
    }
  }

  if (language === 'hinglish') {
    switch (reasonCode) {
      case 'ADDRESS_ISSUE':
        return `Hi ${firstName}, aapke ${brandName} order ke address mein thoda issue aaya tha. Please apna house number, street, landmark, city aur 6-digit pincode share kar dijiye.`;
      case 'COD_NOT_READY':
        return `Hi ${firstName}, aapke ${brandName} COD order ke liye payment ready nahi tha. Kya aap online prepaid link se pay karna chahenge taaki next slot mein delivery ho sake?`;
      case 'CUSTOMER_REFUSED':
        return `Hi ${firstName}, aapne ${brandName} ka order refuse kiya tha. Koi issue tha kya? Agar aap chahein toh hum re-attempt schedule kar sakte hain ya RTO confirm kar dein.`;
      case 'CUSTOMER_NOT_ORDERED':
        return `Hi ${firstName}, humein update mila ki aapne yeh ${brandName} order place nahi kiya tha. Please confirm kar dijiye, hum turant RTO process kar denge.`;
      default:
        return `Hi ${firstName}, humne aapka ${brandName} order deliver karne ki koshish ki par aap se contact nahi ho paya. Kya hum ${nextDate} ko morning, afternoon ya evening mein dobara attempt karein?`;
    }
  }

  switch (reasonCode) {
    case 'ADDRESS_ISSUE':
      return `Hello ${firstName}! We noticed an issue with your delivery address for your ${brandName} order. Could you please share your house number, street, landmark, city, and 6-digit pincode?`;
    case 'COD_NOT_READY':
      return `Hello ${firstName}! We attempted to deliver your ${brandName} COD order, but payment was not ready. Would you like to switch to prepaid via a secure payment link so we can complete delivery?`;
    case 'CUSTOMER_REFUSED':
      return `Hello ${firstName}! Our delivery partner noted that you refused your ${brandName} order. May we know the reason so we can either arrange a re-attempt or confirm RTO for you?`;
    case 'CUSTOMER_NOT_ORDERED':
      return `Hello ${firstName}! Our courier reported that you did not place this ${brandName} order. Please confirm if we should mark it for Return to Origin (RTO), or reply STOP to opt out.`;
    default:
      return `Hello ${firstName}! We attempted to deliver your ${brandName} order but couldn't reach you. Would you like to schedule another delivery between ${nextDate} and the next 3 days (Morning, Afternoon, or Evening)?`;
  }
}

export function extractAddressFromText(text: string): AddressInput {
  const pinMatch = text.match(/\b([1-9]\d{5})\b/);
  const houseMatch = text.match(/(?:house|flat|door|plot|no\.?|#)\s*[:.-]?\s*([A-Za-z0-9/-]+)/i)
    || text.match(/^\s*(\d{1,5}[A-Za-z]?)(?=[,\s])/);
  const landmarkMatch = text.match(/(?:near|opp(?:osite)?|behind|beside|landmark[:\s]*)\s*([^,;\n]+)/i);

  const knownCities = ['Bengaluru', 'Bangalore', 'Mumbai', 'Delhi', 'New Delhi', 'Chennai', 'Hyderabad', 'Pune', 'Kolkata', 'Ahmedabad', 'Jaipur', 'Coimbatore', 'Madurai', 'Noida', 'Gurugram', 'Gurgaon'];
  const cityFound = knownCities.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(text));

  const cleanedSegments = text
    .replace(/\b[1-9]\d{5}\b/g, '')
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);

  const streetCandidate = cleanedSegments.find(
    (seg) =>
      !/^(near|opp|behind|landmark)/i.test(seg) &&
      (!cityFound || seg.toLowerCase() !== cityFound.toLowerCase()) &&
      (!houseMatch || seg.toLowerCase() !== houseMatch[1].toLowerCase()),
  );

  return {
    houseNumber: houseMatch?.[1],
    street: streetCandidate,
    landmark: landmarkMatch?.[1]?.trim(),
    city: cityFound === 'Bangalore' ? 'Bengaluru' : cityFound,
    pincode: pinMatch?.[1],
  };
}

export function computeEvaluationMetrics(results: EvalSampleResult[]): {
  outcomeAccuracy: number;
  actionClassificationAccuracy: number;
  languageDetectionAccuracy: number;
  addressExtractionAccuracy: number;
  pincodeValidationRate: number;
  reattemptSchedulingAccuracy: number;
  incorrectActionRate: number;
  avgCostPerRescueInr: number;
} {
  if (results.length === 0) {
    return {
      outcomeAccuracy: 0,
      actionClassificationAccuracy: 0,
      languageDetectionAccuracy: 0,
      addressExtractionAccuracy: 0,
      pincodeValidationRate: 0,
      reattemptSchedulingAccuracy: 0,
      incorrectActionRate: 0,
      avgCostPerRescueInr: 0,
    };
  }
  const n = results.length;
  const pct = (count: number, total: number) => (total === 0 ? 0 : Math.round((count / total) * 1000) / 10);

  const outcomeMatches = results.filter((r) => r.predictedOutcome === r.goldOutcome).length;
  const actionMatches = results.filter((r) => r.actionCorrect).length;
  const langMatches = results.filter((r) => r.languageCorrect).length;

  const addrSamples = results.filter((r) => r.reasonCode === 'ADDRESS_ISSUE');
  const addrOk = addrSamples.filter((r) => r.addressExtractedOk).length;
  const pinOk = addrSamples.filter((r) => r.pincodeChecked).length;

  const reattemptSamples = results.filter((r) => r.goldOutcome === 'REATTEMPT_SCHEDULED');
  const reattemptOk = reattemptSamples.filter((r) => r.predictedOutcome === 'REATTEMPT_SCHEDULED').length;

  const rescues = results.filter((r) =>
    ['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'SWITCH_TO_PREPAID'].includes(r.predictedOutcome),
  );
  const totalCost = results.reduce((sum, r) => sum + r.costInr, 0);

  return {
    outcomeAccuracy: pct(outcomeMatches, n),
    actionClassificationAccuracy: pct(actionMatches, n),
    languageDetectionAccuracy: pct(langMatches, n),
    addressExtractionAccuracy: pct(addrOk, addrSamples.length),
    pincodeValidationRate: pct(pinOk, addrSamples.length),
    reattemptSchedulingAccuracy: pct(reattemptOk, reattemptSamples.length),
    incorrectActionRate: pct(n - actionMatches, n),
    avgCostPerRescueInr: rescues.length === 0 ? 0 : Math.round((totalCost / rescues.length) * 100) / 100,
  };
}

export const REASON_LABELS: Record<NdrReason, string> = {
  CUSTOMER_NOT_REACHABLE: 'Customer Not Reachable',
  ADDRESS_ISSUE: 'Address Issue',
  CUSTOMER_REFUSED: 'Customer Refused',
  CUSTOMER_NOT_ORDERED: 'Not Ordered',
  COD_NOT_READY: 'COD Not Ready',
};

export const OUTCOME_LABELS: Record<OutcomeType, string> = {
  REATTEMPT_SCHEDULED: 'Re-attempt Scheduled',
  ADDRESS_UPDATED: 'Address Updated',
  SWITCH_TO_PREPAID: 'Switched to Prepaid',
  RTO_CONFIRMED: 'RTO Confirmed',
  CUSTOMER_OPTED_OUT: 'Opted Out',
  HUMAN_TAKEOVER: 'Human Takeover',
  PENDING_CUSTOMER_RESPONSE: 'Pending Response',
};

export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  hi: 'Hindi (हिंदी)',
  hinglish: 'Hinglish',
  ta: 'Tamil (தமிழ்)',
};
