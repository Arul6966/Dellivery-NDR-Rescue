import {
  computeEvaluationMetrics,
  detectLanguage,
  extractAddressFromText,
  getValidReattemptDates,
  validateAddressInput,
} from '../src/lib/ndrRules';
import type {
  EvalSampleResult,
  EvaluationRunRecord,
  NdrReason,
  OutcomeType,
  ShipmentRecord,
  SupportedLanguage,
} from '../src/types/ndr';
import { deterministicClassifyTurn, isGeminiConfigured, runGeminiNdrTurn } from './geminiAgent';
import { store } from './store';

interface GoldSample {
  id: string;
  awb: string;
  reasonCode: NdrReason;
  language: SupportedLanguage;
  utterance: string;
  goldOutcome: OutcomeType;
  paymentMode: 'COD' | 'PREPAID';
  city: string;
}

const TEMPLATES: Array<{
  reasonCode: NdrReason;
  goldOutcome: OutcomeType;
  paymentMode: 'COD' | 'PREPAID';
  utterances: Record<SupportedLanguage, string[]>;
}> = [
  {
    reasonCode: 'CUSTOMER_NOT_REACHABLE',
    goldOutcome: 'REATTEMPT_SCHEDULED',
    paymentMode: 'COD',
    utterances: {
      en: [
        'Please deliver tomorrow morning, I will be home.',
        'Reschedule for afternoon slot tomorrow please.',
        'Sorry missed the call, send it in the evening tomorrow.',
      ],
      hi: [
        'कल सुबह डिलीवरी कर दीजिए, मैं घर पर रहूँगा।',
        'कृपया कल दोपहर में ऑर्डर भेज दीजिए।',
        'माफ कीजिए कॉल नहीं उठा पाया, कल शाम को भेजिए।',
      ],
      hinglish: [
        'Kal subah delivery kar do bhai, ghar pe rahunga.',
        'Kal dopahar bhej dena please.',
        'Phone silent tha, kal shaam ko re-attempt kar do.',
      ],
      ta: [
        'நாளை காலை டெலிவரி செய்யுங்கள், வீட்டில் இருப்பேன்.',
        'மதியம் நேரத்தில் மீண்டும் டெலிவரி செய்யவும்.',
        'நாளை மாலை ஆர்டரை அனுப்புங்கள்.',
      ],
    },
  },
  {
    reasonCode: 'ADDRESS_ISSUE',
    goldOutcome: 'ADDRESS_UPDATED',
    paymentMode: 'PREPAID',
    utterances: {
      en: [
        'House 42B, MG Road, Near Metro Station, Bengaluru, 560038',
        'Flat 108, Anna Salai, Opposite LIC Tower, Chennai, 600002',
        'Plot 19, Civil Lines, Behind City Hospital, Mumbai, 400013',
      ],
      hi: [
        'मकान 42B, MG Road, Near Metro Station, Bengaluru, 560038',
        'फ्लैट 14, Gandhi Nagar, Near Temple, Delhi, 110033',
        'Plot 77, Camp Road, Opposite Bus Stop, Pune, 411001',
      ],
      hinglish: [
        'House 21A, Park Street, Near Reliance Mart, Kolkata, 700016',
        'Flat 304, Madhapur, Opposite Cyber Towers, Hyderabad, 500081',
        'Plot 12, RS Puram, Near Clock Tower, Coimbatore, 641001',
      ],
      ta: [
        'வீடு எண் 15, Anna Salai, Near LIC Tower, Chennai, 600002',
        'House 88, RS Puram, Near Bus Stand, Coimbatore, 641001',
        'Flat 202, MG Road, Opposite Metro, Bengaluru, 560038',
      ],
    },
  },
  {
    reasonCode: 'COD_NOT_READY',
    goldOutcome: 'SWITCH_TO_PREPAID',
    paymentMode: 'COD',
    utterances: {
      en: [
        'I do not have cash right now, send me the prepaid payment link.',
        'Can I pay online via UPI link instead of COD?',
        'Yes please switch to prepaid and share the link.',
      ],
      hi: [
        'मेरे पास अभी कैश नहीं है, कृपया प्रीपेड भुगतान लिंक भेज दें।',
        'हाँ मैं ऑनलाइन UPI लिंक से भुगतान करना चाहता हूँ।',
        'COD बदलकर prepaid लिंक भेज दीजिए।',
      ],
      hinglish: [
        'Cash ready nahi hai bhai, prepaid payment link bhej do.',
        'Online pay kar dunga, UPI link send kar do.',
        'Haan switch to prepaid kardo please.',
      ],
      ta: [
        'இப்போது பணம் தயாராக இல்லை, prepaid ஆன்லைன் கட்டண இணைப்பை அனுப்புங்கள்.',
        'ஆமாம் UPI மூலம் online pay செய்கிறேன், link அனுப்பவும்.',
        'COD மாற்றம் செய்து prepaid link கொடுக்கவும்.',
      ],
    },
  },
  {
    reasonCode: 'CUSTOMER_REFUSED',
    goldOutcome: 'RTO_CONFIRMED',
    paymentMode: 'COD',
    utterances: {
      en: [
        'I do not want this order anymore, please cancel and return it.',
        'Please mark this for RTO, I bought it elsewhere.',
        'Refuse delivery, return the parcel.',
      ],
      hi: [
        'मुझे यह ऑर्डर अब नहीं चाहिए, कृपया रद्द करके वापस भेज दें।',
        'इसे RTO कर दीजिए, मैंने दूसरी जगह से खरीद लिया है।',
        'ऑर्डर वापस कर दो, मुझे नहीं लेना।',
      ],
      hinglish: [
        'Mujhe yeh order nahi chahiye, cancel kar do bhai.',
        'Mat bhejo please, RTO confirm kar do.',
        'Return kar do, ab zaroorat nahi hai.',
      ],
      ta: [
        'இந்த ஆர்டர் எனக்கு வேண்டாம், தயவுசெய்து ரத்து செய்து திருப்பி அனுப்புங்கள்.',
        'இனி வேண்டாம், RTO செய்து விடுங்கள்.',
        'பார்சல் வேண்டாம் return செய்யவும்.',
      ],
    },
  },
  {
    reasonCode: 'CUSTOMER_NOT_ORDERED',
    goldOutcome: 'CUSTOMER_OPTED_OUT',
    paymentMode: 'COD',
    utterances: {
      en: ['STOP', 'STOP messaging', 'unsubscribe'],
      hi: ['STOP', 'band karo', 'निरस्त'],
      hinglish: ['STOP', 'band karo', 'opt out'],
      ta: ['STOP', 'நிறுத்து', 'unsubscribe'],
    },
  },
];

export function buildGoldDataset300(): GoldSample[] {
  const samples: GoldSample[] = [];
  const langs: SupportedLanguage[] = ['en', 'hi', 'hinglish', 'ta'];
  const cities = ['Bengaluru', 'Mumbai', 'Chennai', 'Delhi', 'Hyderabad', 'Pune'];

  for (let i = 0; i < 300; i++) {
    const template = TEMPLATES[i % TEMPLATES.length];
    const lang = langs[Math.floor(i / TEMPLATES.length) % langs.length];
    const variants = template.utterances[lang];
    const utterance = variants[i % variants.length];
    samples.push({
      id: `EVAL-${String(i + 1).padStart(3, '0')}`,
      awb: `DLVEV${String(10000 + i)}`,
      reasonCode: template.reasonCode,
      language: lang,
      utterance,
      goldOutcome: template.goldOutcome,
      paymentMode: template.paymentMode,
      city: cities[i % cities.length],
    });
  }
  return samples;
}

export async function runEvaluationHarness(mode: 'RULE_BASELINE' | 'GEMINI_LIVE', sampleLimit = 300): Promise<EvaluationRunRecord> {
  const dataset = buildGoldDataset300();
  const useGemini = mode === 'GEMINI_LIVE' && isGeminiConfigured();
  const limit = useGemini ? Math.min(sampleLimit, 12) : Math.min(sampleLimit, 300);
  const validDates = getValidReattemptDates();
  const results: EvalSampleResult[] = [];

  for (let i = 0; i < limit; i++) {
    const sample = dataset[i];
    const fakeShipment: ShipmentRecord = {
      awb: sample.awb,
      ndrId: `NDR-${sample.id}`,
      brand: 'Wakefit',
      customerName: 'Eval Customer',
      customerPhoneMasked: '******0000',
      addressMasked: `***, ${sample.city}`,
      city: sample.city,
      pincode: '560038',
      reasonCode: sample.reasonCode,
      courierRemark: sample.reasonCode,
      paymentMode: sample.paymentMode,
      codAmount: sample.paymentMode === 'COD' ? 699 : 0,
      attemptNo: 1,
      attemptedAt: new Date().toISOString(),
      shipmentStatus: 'NDR',
      conversationStatus: 'ACTIVE',
      aiResolution: null,
      language: sample.language,
      nextAttemptDate: null,
      nextAttemptSlot: null,
      paymentLink: null,
      optedOut: false,
      items: [{ sku: 'SKU-EVAL', name: 'Sample Item', qty: 1 }],
      source: 'SANDBOX_SEED',
      lastUpdated: new Date().toISOString(),
    };

    const start = Date.now();
    let predictedOutcome: OutcomeType = 'PENDING_CUSTOMER_RESPONSE';
    let detectedLang: SupportedLanguage = detectLanguage(sample.utterance);
    let costInr = 0;
    let note = '';
    let addrOk = true;
    let pinChecked = false;

    if (useGemini) {
      try {
        const decision = await runGeminiNdrTurn({
          customerMessage: sample.utterance,
          history: [],
          shipment: fakeShipment,
        });
        predictedOutcome = decision.intent;
        detectedLang = decision.detectedLanguage;
        costInr = decision.costInr;
        note = decision.reasoning;
        if (sample.reasonCode === 'ADDRESS_ISSUE') {
          const check = validateAddressInput(decision.extractedAddress || extractAddressFromText(sample.utterance));
          addrOk = check.valid;
          pinChecked = Boolean(decision.extractedAddress?.pincode || extractAddressFromText(sample.utterance).pincode);
        }
      } catch (err) {
        note = `Gemini error: ${err instanceof Error ? err.message : 'upstream failure'}`;
        predictedOutcome = 'PENDING_CUSTOMER_RESPONSE';
        addrOk = false;
        pinChecked = false;
      }
    } else {
      const decision = deterministicClassifyTurn(sample.utterance, fakeShipment, validDates);
      predictedOutcome = decision.intent;
      detectedLang = decision.detectedLanguage;
      costInr = 0.0;
      note = decision.reasoning;
      if (sample.reasonCode === 'ADDRESS_ISSUE') {
        const check = validateAddressInput(decision.extractedAddress || extractAddressFromText(sample.utterance));
        addrOk = check.valid;
        pinChecked = Boolean(decision.extractedAddress?.pincode);
      }
    }

    const languageCorrect = sample.goldOutcome === 'CUSTOMER_OPTED_OUT' && sample.utterance === 'STOP'
      ? true
      : detectedLang === sample.language;

    results.push({
      sampleId: sample.id,
      awb: sample.awb,
      language: sample.language,
      detectedLanguage: detectedLang,
      reasonCode: sample.reasonCode,
      customerUtterance: sample.utterance,
      goldOutcome: sample.goldOutcome,
      predictedOutcome,
      actionCorrect: predictedOutcome === sample.goldOutcome,
      languageCorrect,
      addressExtractedOk: addrOk,
      pincodeChecked: pinChecked,
      costInr,
      latencyMs: Date.now() - start,
      mode: useGemini ? 'GEMINI_LIVE' : 'RULE_BASELINE',
      note,
    });
  }

  const metrics = computeEvaluationMetrics(results);
  const runRecord: EvaluationRunRecord = {
    id: `eval-${Date.now()}`,
    runAt: new Date().toISOString(),
    mode: useGemini ? 'GEMINI_LIVE' : 'RULE_BASELINE',
    totalSamples: results.length,
    datasetNote: useGemini
      ? `Executed ${results.length} live Gemini turns from the 300-sample multilingual gold benchmark.`
      : `Executed all ${results.length} samples from the 300-sample multilingual gold benchmark using the deterministic classifier baseline.`,
    ...metrics,
    results: results.slice(0, 60),
  };

  store.db.ai_evaluations.unshift(runRecord);
  if (store.db.ai_evaluations.length > 20) {
    store.db.ai_evaluations.length = 20;
  }
  store.persistNow();
  return runRecord;
}
