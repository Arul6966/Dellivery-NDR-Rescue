import type {
  AnalyticsPayload,
  BrandConfig,
  ChatMessage,
  ConversationRecord,
  DashboardMetrics,
  EvaluationRunRecord,
  NdrReason,
  ShipmentRecord,
  SupportedLanguage,
  TimelineEvent,
  TmsOperationLog,
  TmsStatus,
} from '../types/ndr';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const msg = typeof data === 'object' && data && 'error' in data ? String((data as { error: unknown }).error) : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  getDashboardMetrics: () => request<DashboardMetrics>('/api/dashboard/metrics'),
  getActivityFeed: (limit = 16) => request<{ items: TimelineEvent[] }>(`/api/dashboard/activity?limit=${limit}`),
  getAnalytics: () => request<AnalyticsPayload>('/api/analytics'),

  getShipments: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    return request<{ data: ShipmentRecord[]; total: number; page: number; perPage: number; totalPages: number }>(
      `/api/shipments?${qs.toString()}`,
    );
  },
  getShipment: (awb: string) => request<ShipmentRecord>(`/api/shipments/${encodeURIComponent(awb)}`),
  getShipmentTimeline: (awb: string) => request<{ awb: string; events: TimelineEvent[] }>(`/api/shipments/${encodeURIComponent(awb)}/timeline`),

  getConversations: (params?: { status?: string; requiresHuman?: boolean; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.requiresHuman) qs.set('requiresHuman', 'true');
    if (params?.search) qs.set('search', params.search);
    return request<{ data: ConversationRecord[] }>(`/api/conversations?${qs.toString()}`);
  },
  getConversation: (id: string) =>
    request<{ conversation: ConversationRecord; messages: ChatMessage[]; shipment: ShipmentRecord }>(`/api/conversations/${encodeURIComponent(id)}`),
  startConversation: (awb: string, language?: SupportedLanguage, forceRestart = false) =>
    request<{ conversation: ConversationRecord; initialMessages: ChatMessage[]; shipment: ShipmentRecord }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ awb, language, forceRestart }),
    }),
  sendMessage: (id: string, text: string, sender: 'CUSTOMER' | 'OPERATOR' = 'CUSTOMER') =>
    request<{ conversation: ConversationRecord; shipment: ShipmentRecord; addedMessages: ChatMessage[] }>(
      `/api/conversations/${encodeURIComponent(id)}/messages`,
      { method: 'POST', body: JSON.stringify({ text, sender }) },
    ),
  takeoverConversation: (id: string) =>
    request<{ conversation: ConversationRecord }>(`/api/conversations/${encodeURIComponent(id)}/takeover`, { method: 'POST' }),
  resumeConversation: (id: string) =>
    request<{ conversation: ConversationRecord }>(`/api/conversations/${encodeURIComponent(id)}/resume`, { method: 'POST' }),

  getTmsStatus: () => request<TmsStatus>('/api/tms/status'),
  getTmsOperations: () => request<{ data: TmsOperationLog[] }>('/api/tms/operations'),
  createTmsTenant: () => request<{ tenantId: string; ndrEvents: number }>('/api/tms/tenant', { method: 'POST' }),
  syncTmsNdr: (pages = 1) =>
    request<{ syncedCount: number; totalAvailable: number; tenantId: string; lastSyncAt: string }>('/api/tms/sync', {
      method: 'POST',
      body: JSON.stringify({ pages }),
    }),
  checkPincode: (pincode: string) =>
    request<{ pincode: string; valid: boolean; serviceable: boolean; verifiedFromTms: boolean; error?: string }>('/api/tms/pincode', {
      method: 'POST',
      body: JSON.stringify({ pincode }),
    }),
  createSandboxNdr: (reasonCode: NdrReason, language: SupportedLanguage, customerName: string) =>
    request<{ shipment: ShipmentRecord }>('/api/tms/sandbox-ndr', {
      method: 'POST',
      body: JSON.stringify({ reasonCode, language, customerName }),
    }),
  runTmsDiagnostics: (params?: { pincode?: string; awb?: string }) =>
    request<import('../types/ndr').TmsDiagnosticsReport>('/api/tms/diagnostics', {
      method: 'POST',
      body: JSON.stringify(params ?? {}),
    }),
  getTmsHttpTraces: () =>
    request<{ data: import('../types/ndr').TmsHttpTrace[] }>('/api/tms/diagnostics/traces'),
  clearTmsHttpTraces: () =>
    request<{ cleared: boolean }>('/api/tms/diagnostics/traces', { method: 'DELETE' }),

  getEvaluations: () => request<{ data: EvaluationRunRecord[] }>('/api/evaluations'),
  runEvaluation: (mode: 'RULE_BASELINE' | 'GEMINI_LIVE', sampleLimit?: number) =>
    request<EvaluationRunRecord>('/api/evaluations/run', {
      method: 'POST',
      body: JSON.stringify({ mode, sampleLimit }),
    }),

  getBrands: () => request<{ data: BrandConfig[] }>('/api/brands'),
  saveBrand: (brand: Partial<BrandConfig> & { name: string }) =>
    request<{ brand: BrandConfig }>('/api/brands', { method: 'POST', body: JSON.stringify(brand) }),
};
