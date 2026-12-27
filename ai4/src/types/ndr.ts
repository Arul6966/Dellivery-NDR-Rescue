export type NdrReason =
  | 'CUSTOMER_NOT_REACHABLE'
  | 'ADDRESS_ISSUE'
  | 'CUSTOMER_REFUSED'
  | 'CUSTOMER_NOT_ORDERED'
  | 'COD_NOT_READY';

export type SupportedLanguage = 'en' | 'hi' | 'hinglish' | 'ta';

export type OutcomeType =
  | 'REATTEMPT_SCHEDULED'
  | 'ADDRESS_UPDATED'
  | 'SWITCH_TO_PREPAID'
  | 'RTO_CONFIRMED'
  | 'CUSTOMER_OPTED_OUT'
  | 'HUMAN_TAKEOVER'
  | 'PENDING_CUSTOMER_RESPONSE';

export type ShipmentStatus = 'NDR' | 'REATTEMPT_SCHEDULED' | 'ADDRESS_UPDATED' | 'PREPAID_LINK_SENT' | 'RTO_CONFIRMED' | 'OPTED_OUT' | 'DELIVERED';

export type ConversationStatus = 'ACTIVE' | 'RESOLVED' | 'HUMAN_TAKEOVER' | 'OPTED_OUT' | 'AWAITING_CUSTOMER' | 'ESCALATED';

export type DeliverySlot = 'morning' | 'afternoon' | 'evening';

export interface ShipmentItem {
  sku: string;
  name: string;
  qty: number;
}

export interface ShipmentRecord {
  awb: string;
  ndrId: string;
  brand: string;
  customerName: string;
  customerPhoneMasked: string;
  addressMasked: string;
  city: string;
  pincode: string;
  reasonCode: NdrReason;
  courierRemark: string;
  paymentMode: 'COD' | 'PREPAID';
  codAmount: number;
  attemptNo: number;
  attemptedAt: string;
  shipmentStatus: ShipmentStatus;
  conversationStatus: ConversationStatus;
  aiResolution: OutcomeType | null;
  language: SupportedLanguage;
  nextAttemptDate: string | null;
  nextAttemptSlot: DeliverySlot | null;
  paymentLink: string | null;
  optedOut: boolean;
  items: ShipmentItem[];
  source: 'TMS_LIVE' | 'SANDBOX_SEED';
  lastUpdated: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  sender: 'AI' | 'CUSTOMER' | 'OPERATOR' | 'SYSTEM';
  text: string;
  language: SupportedLanguage;
  timestamp: string;
  deliveryStatus: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  intent?: string;
  actionTriggered?: string;
  tmsVerified?: boolean;
  tokensUsed?: number;
  costInr?: number;
}

export interface ConversationRecord {
  id: string;
  awb: string;
  ndrId: string;
  brand: string;
  customerName: string;
  language: SupportedLanguage;
  reasonCode: NdrReason;
  status: ConversationStatus;
  outcome: OutcomeType;
  aiPaused: boolean;
  reminderSent: boolean;
  requiresHuman: boolean;
  escalationReason?: string;
  lastMessageAt: string;
  createdAt: string;
  resolvedAt?: string;
  totalTokens: number;
  totalCostInr: number;
  lastAiDecision?: {
    intent: string;
    confidence: number;
    proposedAction: string;
    reasoning: string;
    extractedData?: Record<string, string>;
    at: string;
  };
  tmsApiKeyOverride?: string;
}

export interface TimelineEvent {
  id: string;
  awb: string;
  eventType:
    | 'NDR_RECEIVED'
    | 'CONVERSATION_INITIATED'
    | 'CUSTOMER_CONTACTED'
    | 'CUSTOMER_REPLY_RECEIVED'
    | 'REMINDER_SENT'
    | 'SLOT_COLLECTED'
    | 'ADDRESS_VALIDATED'
    | 'TMS_UPDATE_REQUESTED'
    | 'TMS_UPDATE_CONFIRMED'
    | 'TMS_VERIFICATION_RETRY'
    | 'PAYMENT_LINK_GENERATED'
    | 'HUMAN_TAKEOVER'
    | 'AI_RESUMED'
    | 'SHIPMENT_RESCUED'
    | 'RTO_CONFIRMED'
    | 'CUSTOMER_OPTED_OUT';
  title: string;
  detail: string;
  timestamp: string;
  actor: 'SYSTEM' | 'AI' | 'CUSTOMER' | 'OPERATOR' | 'TMS';
}

export interface TmsOperationLog {
  id: string;
  idempotencyKey: string;
  awb: string;
  operation: 'REATTEMPT' | 'ADDRESS_UPDATE' | 'SWITCH_PREPAID' | 'RTO' | 'OPT_OUT' | 'PINCODE_CHECK' | 'SYNC_NDR' | 'GET_SHIPMENT';
  endpoint: string;
  method: 'GET' | 'POST';
  status: 'PENDING' | 'VERIFIED_SUCCESS' | 'FAILED' | 'RECOVERED_AFTER_TIMEOUT';
  attempts: number;
  httpStatus?: number;
  latencyMs: number;
  requestPayload?: Record<string, unknown>;
  responseSummary: string;
  createdAt: string;
}

export interface BrandConfig {
  id: string;
  name: string;
  tone: 'friendly' | 'formal' | 'empathetic' | 'concise';
  supportedLanguages: SupportedLanguage[];
  allowedActions: Array<'REATTEMPT_SCHEDULED' | 'ADDRESS_UPDATED' | 'SWITCH_TO_PREPAID' | 'RTO_CONFIRMED'>;
  maxReminders: number;
  reminderDelayMinutes: number;
  escalateAfterAttempts: number;
  escalateOnRefusal: boolean;
  updatedAt: string;
}

export interface DashboardMetrics {
  totalNdr: number;
  customersContacted: number;
  successfulConversations: number;
  rescuedShipments: number;
  failedShipments: number;
  pendingConversations: number;
  rtoConfirmed: number;
  rescuePercentage: number;
  avgResolutionMinutes: number;
  estimatedRtoSavingsInr: number;
  aiCostPerRescueInr: number;
  optedOutCount: number;
  humanTakeoverCount: number;
  tmsTotalAvailable: number;
}

export interface AnalyticsPayload {
  dailyVolume: Array<{ date: string; ndr: number; rescued: number; rto: number }>;
  reasonDistribution: Array<{ reason: NdrReason; count: number; rescued: number }>;
  languageDistribution: Array<{ language: SupportedLanguage; count: number }>;
  reattemptSuccessRate: Array<{ attempt: string; rate: number; count: number }>;
  rtoTrend: Array<{ date: string; rate: number; target: number }>;
  aiCostBreakdown: Array<{ category: string; costInr: number }>;
}

export interface EvalSampleResult {
  sampleId: string;
  awb: string;
  language: SupportedLanguage;
  detectedLanguage: SupportedLanguage;
  reasonCode: NdrReason;
  customerUtterance: string;
  goldOutcome: OutcomeType;
  predictedOutcome: OutcomeType;
  actionCorrect: boolean;
  languageCorrect: boolean;
  addressExtractedOk: boolean;
  pincodeChecked: boolean;
  costInr: number;
  latencyMs: number;
  mode: 'GEMINI_LIVE' | 'RULE_BASELINE';
  note: string;
}

export interface EvaluationRunRecord {
  id: string;
  runAt: string;
  mode: 'GEMINI_LIVE' | 'RULE_BASELINE';
  totalSamples: number;
  datasetNote: string;
  outcomeAccuracy: number;
  actionClassificationAccuracy: number;
  languageDetectionAccuracy: number;
  addressExtractionAccuracy: number;
  pincodeValidationRate: number;
  reattemptSchedulingAccuracy: number;
  incorrectActionRate: number;
  avgCostPerRescueInr: number;
  results: EvalSampleResult[];
}

export interface TmsStatus {
  baseUrl: string;
  connected: boolean;
  tenantId: string | null;
  hasApiKey: boolean;
  geminiConfigured: boolean;
  geminiModel: string;
  evalEndpointsEnabled: boolean;
  rateLimitPerMin: number;
  requestsUsedLastMin: number;
  totalSyncedRecords: number;
  totalAvailableInTms: number;
  lastSyncAt: string | null;
  lastError: string | null;
  storageMode: 'JSON_DOCUMENT_STORE';
}

export interface TmsHttpTrace {
  id: string;
  source: 'DIAGNOSTICS' | 'TMS_CALL';
  method: 'GET' | 'POST';
  url: string;
  endpoint: string;
  httpStatus: number;
  ok: boolean;
  latencyMs: number;
  attempts: number;
  timedOut: boolean;
  startedAt: string;
  finishedAt: string;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  responseHeaders: Record<string, string>;
  responseBodyPreview: string;
  error?: string;
}

export interface TmsDiagnosticProbe {
  id: 'ndr_feed' | 'pincode_lookup' | 'shipment_lookup';
  name: string;
  method: 'GET';
  endpoint: string;
  ok: boolean;
  httpStatus: number;
  latencyMs: number;
  attempts: number;
  timedOut: boolean;
  summary: string;
  error?: string;
  httpTrace?: TmsHttpTrace;
}

export interface TmsDiagnosticsReport {
  checkedAt: string;
  baseUrl: string;
  tenantId: string | null;
  hasApiKey: boolean;
  overallStatus: 'HEALTHY' | 'DEGRADED' | 'UNREACHABLE';
  passedCount: number;
  totalProbes: number;
  avgLatencyMs: number;
  minLatencyMs: number;
  maxLatencyMs: number;
  totalDurationMs: number;
  requestsUsedLastMin: number;
  rateLimitPerMin: number;
  probes: TmsDiagnosticProbe[];
}

export type AppRoute =
  | 'dashboard'
  | 'shipments'
  | 'conversations'
  | 'chat'
  | 'tracking'
  | 'tms'
  | 'analytics'
  | 'takeover'
  | 'brands'
  | 'evaluation'
  | 'settings';
