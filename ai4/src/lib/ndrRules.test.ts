import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIdempotencyKey,
  computeEvaluationMetrics,
  detectLanguage,
  extractAddressFromText,
  getValidReattemptDates,
  isAbusiveMessage,
  isActionAllowedForBrand,
  isStopOptOut,
  maskAddress,
  maskPhoneNumber,
  sanitizeTextForPrompt,
  validateAddressInput,
  validateReattemptDateAndSlot,
} from './ndrRules';

test('PII masking hides phone digits and house numbers', () => {
  assert.equal(maskPhoneNumber('9876543210'), '******3210');
  assert.equal(maskPhoneNumber('+91 91234 56789'), '********6789');
  assert.equal(maskAddress('42B, MG Road, Indiranagar', 'Bengaluru', '560038'), '***, Indiranagar, Bengaluru (560038)');
  assert.equal(sanitizeTextForPrompt('Call me at 9876543210 please'), 'Call me at [REDACTED_PHONE] please');
});

test('language detection distinguishes English, Hindi, Hinglish, and Tamil', () => {
  assert.equal(detectLanguage('Please deliver tomorrow morning'), 'en');
  assert.equal(detectLanguage('कल सुबह डिलीवरी कर दीजिए'), 'hi');
  assert.equal(detectLanguage('Kal shaam ko ghar pe bhej do bhai'), 'hinglish');
  assert.equal(detectLanguage('நாளை காலை டெலிவரி செய்யுங்கள்'), 'ta');
});

test('STOP opt-out and abuse detection trigger safely', () => {
  assert.equal(isStopOptOut('STOP'), true);
  assert.equal(isStopOptOut('stop messaging'), true);
  assert.equal(isStopOptOut('நிறுத்து'), true);
  assert.equal(isStopOptOut('Please stop by the bus stop landmark near my house'), false);
  assert.equal(isAbusiveMessage('This is a scam and you are an idiot'), true);
  assert.equal(isAbusiveMessage('Can you deliver in the evening?'), false);
});

test('re-attempt date validation enforces today..+3 days IST and excludes Sundays', () => {
  // Friday 2026-12-25T06:00:00Z -> Friday IST (5), +1 Sat (6), +2 Sun (0 excluded), +3 Mon (1)
  const friday = new Date('2026-12-25T06:00:00Z');
  const validDates = getValidReattemptDates(friday);
  assert.deepEqual(validDates, ['2026-12-25', '2026-12-26', '2026-12-28']);

  assert.equal(validateReattemptDateAndSlot('2026-12-26', 'morning', friday).valid, true);
  assert.equal(validateReattemptDateAndSlot('2026-12-27', 'evening', friday).valid, false); // Sunday
  assert.equal(validateReattemptDateAndSlot('2026-12-29', 'afternoon', friday).valid, false); // +4 days
  assert.equal(validateReattemptDateAndSlot('2026-12-26', 'midnight', friday).valid, false);
});

test('address validation and extraction handle complete vs partial addresses', () => {
  const incomplete = validateAddressInput({ houseNumber: '12', city: 'Pune', pincode: '411001' });
  assert.equal(incomplete.valid, false);
  assert.ok(incomplete.missing.includes('landmark'));

  const complete = extractAddressFromText('House 42B, Anna Salai, Near LIC Tower, Chennai, 600002');
  const checked = validateAddressInput(complete);
  assert.equal(checked.valid, true);
  assert.equal(complete.pincode, '600002');
  assert.equal(complete.city, 'Chennai');
});

test('idempotency keys are deterministic and brand policy is enforced', () => {
  const k1 = buildIdempotencyKey('dlv123', 'reattempt', '2026-12-26-morning');
  const k2 = buildIdempotencyKey('DLV123', 'REATTEMPT', '2026-12-26-morning');
  assert.equal(k1, k2);
  assert.equal(k1, 'ndr:DLV123:REATTEMPT:2026-12-26-morning');

  const brand = {
    id: 'b1',
    name: 'Wakefit',
    tone: 'friendly' as const,
    supportedLanguages: ['en' as const],
    allowedActions: ['REATTEMPT_SCHEDULED' as const],
    maxReminders: 1,
    reminderDelayMinutes: 120,
    escalateAfterAttempts: 3,
    escalateOnRefusal: true,
    updatedAt: '',
  };
  assert.equal(isActionAllowedForBrand(brand, 'REATTEMPT_SCHEDULED'), true);
  assert.equal(isActionAllowedForBrand(brand, 'SWITCH_TO_PREPAID'), false);
  assert.equal(isActionAllowedForBrand(brand, 'CUSTOMER_OPTED_OUT'), true);
});

test('evaluation metrics compute accurate percentages and cost per rescue', () => {
  const metrics = computeEvaluationMetrics([
    {
      sampleId: '1', awb: 'A1', language: 'en', detectedLanguage: 'en',
      reasonCode: 'CUSTOMER_NOT_REACHABLE', customerUtterance: 'tomorrow morning',
      goldOutcome: 'REATTEMPT_SCHEDULED', predictedOutcome: 'REATTEMPT_SCHEDULED',
      actionCorrect: true, languageCorrect: true, addressExtractedOk: true, pincodeChecked: true,
      costInr: 1.5, latencyMs: 120, mode: 'RULE_BASELINE', note: '',
    },
    {
      sampleId: '2', awb: 'A2', language: 'ta', detectedLanguage: 'en',
      reasonCode: 'ADDRESS_ISSUE', customerUtterance: '42, MG Road, Near Metro, Bengaluru, 560001',
      goldOutcome: 'ADDRESS_UPDATED', predictedOutcome: 'HUMAN_TAKEOVER',
      actionCorrect: false, languageCorrect: false, addressExtractedOk: true, pincodeChecked: true,
      costInr: 0.5, latencyMs: 90, mode: 'RULE_BASELINE', note: '',
    },
  ]);
  assert.equal(metrics.outcomeAccuracy, 50);
  assert.equal(metrics.languageDetectionAccuracy, 50);
  assert.equal(metrics.addressExtractionAccuracy, 100);
  assert.equal(metrics.incorrectActionRate, 50);
  assert.equal(metrics.avgCostPerRescueInr, 2);
});
