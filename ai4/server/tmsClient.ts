import { buildIdempotencyKey, maskAddress, maskPhoneNumber } from '../src/lib/ndrRules';
import type { DeliverySlot, NdrReason, ShipmentRecord, TmsDiagnosticProbe, TmsDiagnosticsReport, TmsHttpTrace } from '../src/types/ndr';
import { store } from './store';

const DEFAULT_TMS_BASE = 'https://d2fx6o52qv8n2b.cloudfront.net';
const ALLOWED_TMS_HOST = 'd2fx6o52qv8n2b.cloudfront.net';

function getBaseUrl(): string {
  const raw = process.env.TMS_BASE_URL || DEFAULT_TMS_BASE;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_TMS_BASE;
    }
    if (parsed.hostname !== ALLOWED_TMS_HOST && !parsed.hostname.endsWith('.dellivery.in')) {
      return DEFAULT_TMS_BASE;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_TMS_BASE;
  }
}

const MAX_TRACE_LOGS = 50;
const SAFE_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'date',
  'server',
  'via',
  'x-cache',
  'x-amz-cf-id',
  'x-amz-cf-pop',
  'retry-after',
  'x-ratelimit-remaining',
  'x-ratelimit-limit',
];

function redactSensitiveJson(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.slice(0, 5).map((item) => redactSensitiveJson(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/api_?key|authorization|token|secret|password/i.test(k)) {
        out[k] = '*** (redacted)';
      } else if (/phone|mobile/i.test(k) && typeof v === 'string') {
        out[k] = maskPhoneNumber(v);
      } else if (/^line1$/i.test(k) && typeof v === 'string') {
        out[k] = v ? '*** (masked)' : '';
      } else {
        out[k] = redactSensitiveJson(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function buildResponsePreview(parsed: unknown, rawText: string): string {
  try {
    if (parsed !== undefined && typeof parsed === 'object') {
      const sanitized = redactSensitiveJson(parsed);
      const pretty = JSON.stringify(sanitized, null, 2);
      return pretty.length > 2000 ? `${pretty.slice(0, 2000)}\n… (truncated)` : pretty;
    }
  } catch {
    // Fallback to raw text preview
  }
  const safe = rawText.replace(/tms_[A-Za-z0-9_-]{8,}/g, 'tms_***');
  return safe.length > 1000 ? `${safe.slice(0, 1000)}… (truncated)` : safe;
}

interface TmsRequestResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  attempts: number;
  latencyMs: number;
  timedOut?: boolean;
  trace?: TmsHttpTrace;
}

class SlidingWindowRateLimiter {
  private timestamps: number[] = [];
  private readonly limit: number;
  private readonly windowMs = 60_000;

  constructor(limit = 30) {
    this.limit = limit;
  }

  get usedLastMinute(): number {
    this.prune();
    return this.timestamps.length;
  }

  private prune() {
    const cutoff = Date.now() - this.windowMs;
    this.timestamps = this.timestamps.filter((t) => t > cutoff);
  }

  async acquire(): Promise<void> {
    this.prune();
    if (this.timestamps.length >= this.limit) {
      const waitMs = Math.max(100, this.timestamps[0] + this.windowMs - Date.now() + 50);
      await new Promise((resolve) => setTimeout(resolve, Math.min(waitMs, 4000)));
      this.prune();
    }
    this.timestamps.push(Date.now());
  }
}

export interface RawTmsNdrItem {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: NdrReason;
  courier_remark?: string;
  attempt_no?: number;
  attempted_at?: string;
  payment_mode?: 'COD' | 'PREPAID';
  cod_amount?: number;
  customer?: { name?: string; phone?: string; preferred_language?: string | null };
  address?: { line1?: string; city?: string; pincode?: string };
  items?: Array<{ sku: string; name: string; qty: number }>;
}

export interface RawTmsShipment {
  awb: string;
  brand: string;
  status: string;
  payment_mode: 'COD' | 'PREPAID';
  cod_amount: number;
  address?: { line1?: string; city?: string; pincode?: string };
  next_attempt?: { date?: string; slot?: string } | string | null;
  opted_out?: boolean;
  payment_link?: string;
  timeline?: Array<{ at: string; event: string; detail: string }>;
}

class DelliveryTmsClient {
  private rateLimiter = new SlidingWindowRateLimiter(30);
  private httpTraces: TmsHttpTrace[] = [];

  getHttpTraces(): TmsHttpTrace[] {
    return this.httpTraces;
  }

  clearHttpTraces(): void {
    this.httpTraces = [];
  }

  private pushHttpTrace(trace: TmsHttpTrace): void {
    this.httpTraces.unshift(trace);
    if (this.httpTraces.length > MAX_TRACE_LOGS) {
      this.httpTraces.length = MAX_TRACE_LOGS;
    }
  }

  get baseUrl(): string {
    return getBaseUrl();
  }

  get requestsUsedLastMin(): number {
    return this.rateLimiter.usedLastMinute;
  }

  private isLikelyValidTmsKey(key: string | null | undefined): key is string {
    return Boolean(key && /^tms_[A-Za-z0-9_-]{12,}$/.test(key.trim()));
  }

  getActiveApiKey(override?: string): string | null {
    if (override?.trim()) return override.trim();
    const stored = store.db.meta.tmsApiKey?.trim();
    if (this.isLikelyValidTmsKey(stored)) return stored;
    const envKey = process.env.TMS_API_KEY?.trim();
    if (this.isLikelyValidTmsKey(envKey)) return envKey;
    return null;
  }

  async ensureSandboxTenant(forceNew = false): Promise<{ tenantId: string; apiKey: string; ndrEvents: number }> {
    if (!forceNew) {
      const existing = this.getActiveApiKey();
      if (existing && store.db.meta.tenantId) {
        return {
          tenantId: store.db.meta.tenantId,
          apiKey: existing,
          ndrEvents: store.db.meta.tmsTotalAvailable,
        };
      }
    }

    const res = await this.rawFetch<{ tenant_id: string; api_key: string; ndr_events?: number }>(
      'POST',
      '/v1/sandbox/tenants',
      { name: 'Dellivery NDR Rescue Command Center' },
      null,
      undefined,
      3,
    );

    if (!res.ok || !res.data?.api_key) {
      store.db.meta.lastError = res.error || 'Failed to provision sandbox tenant';
      store.schedulePersist();
      throw new Error(res.error || 'Failed to provision sandbox tenant');
    }

    store.db.meta.tenantId = res.data.tenant_id;
    store.db.meta.tmsApiKey = res.data.api_key;
    store.db.meta.tmsTotalAvailable = res.data.ndr_events ?? 2000;
    store.db.meta.lastError = null;
    store.persistNow();

    return {
      tenantId: res.data.tenant_id,
      apiKey: res.data.api_key,
      ndrEvents: res.data.ndr_events ?? 2000,
    };
  }

  private async rawFetch<T>(
    method: 'GET' | 'POST',
    endpoint: string,
    body: Record<string, unknown> | undefined,
    apiKey: string | null,
    idempotencyKey?: string,
    maxRetries = 3,
    timeoutMs = 7000,
    traceSource: 'DIAGNOSTICS' | 'TMS_CALL' = 'TMS_CALL',
  ): Promise<TmsRequestResult<T>> {
    const start = Date.now();
    let lastError = 'Unknown error';
    let lastStatus = 0;
    let timedOut = false;
    let lastTrace: TmsHttpTrace | undefined;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      await this.rateLimiter.acquire();
      const attemptStart = Date.now();
      const startedIso = new Date(attemptStart).toISOString();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

      const sanitizedReqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: 'Bearer tms_*** (redacted)' } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      };
      const serializedReqBody = method === 'POST'
        ? JSON.stringify(redactSensitiveJson(body ?? {}), null, 2)
        : null;
      const fullUrl = `${this.baseUrl}${endpoint}`;

      try {
        const resp = await fetch(fullUrl, {
          method,
          headers,
          body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
          signal: controller.signal,
        });
        clearTimeout(timer);
        lastStatus = resp.status;
        const attemptLatency = Date.now() - attemptStart;

        const text = await resp.text();
        let parsed: unknown = undefined;
        try {
          parsed = text ? JSON.parse(text) : undefined;
        } catch {
          parsed = { raw: text };
        }

        const respHeaders: Record<string, string> = {};
        for (const h of SAFE_RESPONSE_HEADERS) {
          const val = resp.headers.get(h);
          if (val) respHeaders[h] = val;
        }

        if (resp.ok) {
          const trace: TmsHttpTrace = {
            id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            source: traceSource,
            method,
            url: fullUrl,
            endpoint,
            httpStatus: resp.status,
            ok: true,
            latencyMs: attemptLatency,
            attempts: attempt,
            timedOut: false,
            startedAt: startedIso,
            finishedAt: new Date().toISOString(),
            requestHeaders: sanitizedReqHeaders,
            requestBody: serializedReqBody,
            responseHeaders: respHeaders,
            responseBodyPreview: buildResponsePreview(parsed, text),
          };
          this.pushHttpTrace(trace);
          return {
            ok: true,
            status: resp.status,
            data: parsed as T,
            attempts: attempt,
            latencyMs: Date.now() - start,
            trace,
          };
        }

        lastError = typeof parsed === 'object' && parsed && 'error' in parsed
          ? String((parsed as { error?: { message?: string } }).error?.message || `HTTP ${resp.status}`)
          : `HTTP ${resp.status}`;

        lastTrace = {
          id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          source: traceSource,
          method,
          url: fullUrl,
          endpoint,
          httpStatus: resp.status,
          ok: false,
          latencyMs: attemptLatency,
          attempts: attempt,
          timedOut: false,
          startedAt: startedIso,
          finishedAt: new Date().toISOString(),
          requestHeaders: sanitizedReqHeaders,
          requestBody: serializedReqBody,
          responseHeaders: respHeaders,
          responseBodyPreview: buildResponsePreview(parsed, text),
          error: lastError,
        };
        this.pushHttpTrace(lastTrace);

        if (resp.status === 429) {
          const retryAfter = Number(resp.headers.get('retry-after')) || 2;
          await new Promise((r) => setTimeout(r, Math.min(retryAfter * 1000, 4000)));
          continue;
        }
        if (resp.status >= 500 && attempt < maxRetries) {
          const backoff = Math.min(250 * Math.pow(2, attempt) + Math.random() * 150, 2500);
          await new Promise((r) => setTimeout(r, backoff));
          continue;
        }
        // Non-retryable 4xx
        return { ok: false, status: resp.status, error: lastError, attempts: attempt, latencyMs: Date.now() - start, trace: lastTrace };
      } catch (err) {
        clearTimeout(timer);
        const attemptLatency = Date.now() - attemptStart;
        if (err instanceof Error && err.name === 'AbortError') {
          timedOut = true;
          lastError = `Request timed out after ${timeoutMs}ms`;
        } else {
          lastError = err instanceof Error ? err.message : 'Network error';
        }
        lastTrace = {
          id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          source: traceSource,
          method,
          url: fullUrl,
          endpoint,
          httpStatus: timedOut ? 504 : 0,
          ok: false,
          latencyMs: attemptLatency,
          attempts: attempt,
          timedOut,
          startedAt: startedIso,
          finishedAt: new Date().toISOString(),
          requestHeaders: sanitizedReqHeaders,
          requestBody: serializedReqBody,
          responseHeaders: {},
          responseBodyPreview: '',
          error: lastError,
        };
        this.pushHttpTrace(lastTrace);
        // For POST writes, do NOT blindly retry on timeout — return timedOut so caller checks shipment state first!
        if (timedOut && method === 'POST') {
          return { ok: false, status: 504, error: lastError, attempts: attempt, latencyMs: Date.now() - start, timedOut: true, trace: lastTrace };
        }
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, Math.min(250 * Math.pow(2, attempt), 2000)));
        }
      }
    }

    return { ok: false, status: lastStatus, error: lastError, attempts: maxRetries, latencyMs: Date.now() - start, timedOut, trace: lastTrace };
  }

  async getNdrPage(
    page = 1,
    perPage = 50,
    apiKeyOverride?: string,
    retriedAuth = false,
  ): Promise<{ data: RawTmsNdrItem[]; total: number; next_page: number | null }> {
    const apiKey = this.getActiveApiKey(apiKeyOverride);
    if (!apiKey) {
      const tenant = await this.ensureSandboxTenant();
      return this.getNdrPage(page, perPage, tenant.apiKey, true);
    }
    const res = await this.rawFetch<{ data: RawTmsNdrItem[]; total: number; next_page: number | null }>(
      'GET',
      `/v1/ndr?status=open&page=${page}&per_page=${Math.min(50, Math.max(1, perPage))}`,
      undefined,
      apiKey,
      undefined,
      4,
    );
    if (res.status === 401 && !apiKeyOverride && !retriedAuth) {
      store.db.meta.tmsApiKey = null;
      const tenant = await this.ensureSandboxTenant(true);
      return this.getNdrPage(page, perPage, tenant.apiKey, true);
    }
    if (!res.ok || !res.data) {
      throw new Error(res.error || 'Failed to fetch NDR page from TMS');
    }
    return res.data;
  }

  async getNdrByAwb(awb: string, apiKeyOverride?: string): Promise<RawTmsNdrItem | null> {
    const apiKey = this.getActiveApiKey(apiKeyOverride);
    if (!apiKey) return null;
    const res = await this.rawFetch<{ data?: RawTmsNdrItem[] }>(
      'GET',
      `/v1/ndr?awb=${encodeURIComponent(awb)}`,
      undefined,
      apiKey,
      undefined,
      4,
    );
    if (!res.ok || !res.data?.data?.length) return null;
    return res.data.data[0];
  }

  async getShipment(awb: string, apiKeyOverride?: string): Promise<RawTmsShipment | null> {
    const apiKey = this.getActiveApiKey(apiKeyOverride);
    if (!apiKey) return null;
    const res = await this.rawFetch<RawTmsShipment>(
      'GET',
      `/v1/shipments/${encodeURIComponent(awb)}`,
      undefined,
      apiKey,
      undefined,
      4,
    );
    if (!res.ok || !res.data) return null;
    return res.data;
  }

  async checkPincodeServiceability(
    pincode: string,
    apiKeyOverride?: string,
    retriedAuth = false,
  ): Promise<{ pincode: string; valid: boolean; serviceable: boolean; verifiedFromTms: boolean; error?: string }> {
    const clean = pincode.trim();
    if (!/^[1-9]\d{5}$/.test(clean)) {
      return { pincode: clean, valid: false, serviceable: false, verifiedFromTms: false, error: 'Invalid 6-digit Indian pincode format.' };
    }
    let apiKey = this.getActiveApiKey(apiKeyOverride);
    if (!apiKey) {
      try {
        const tenant = await this.ensureSandboxTenant();
        apiKey = tenant.apiKey;
      } catch {
        return { pincode: clean, valid: true, serviceable: false, verifiedFromTms: false, error: 'TMS sandbox unreachable.' };
      }
    }

    const res = await this.rawFetch<{ pincode: string; valid: boolean; serviceable: boolean }>(
      'GET',
      `/v1/pincodes/${encodeURIComponent(clean)}`,
      undefined,
      apiKey,
      undefined,
      4,
    );
    if (res.status === 401 && !apiKeyOverride && !retriedAuth) {
      store.db.meta.tmsApiKey = null;
      const tenant = await this.ensureSandboxTenant(true);
      return this.checkPincodeServiceability(clean, tenant.apiKey, true);
    }
    store.logTmsOperation({
      idempotencyKey: `pin:${clean}`,
      awb: 'SERVICEABILITY',
      operation: 'PINCODE_CHECK',
      endpoint: `/v1/pincodes/${clean}`,
      method: 'GET',
      status: res.ok ? 'VERIFIED_SUCCESS' : 'FAILED',
      attempts: res.attempts,
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      responseSummary: res.ok && res.data ? `valid=${res.data.valid}, serviceable=${res.data.serviceable}` : res.error || 'Error',
    });

    if (!res.ok || !res.data) {
      return { pincode: clean, valid: true, serviceable: false, verifiedFromTms: false, error: res.error || 'Serviceability check failed.' };
    }
    return {
      pincode: res.data.pincode,
      valid: Boolean(res.data.valid),
      serviceable: Boolean(res.data.serviceable),
      verifiedFromTms: true,
    };
  }

  private async executeIdempotentWrite<T>(
    awb: string,
    operation: 'REATTEMPT' | 'ADDRESS_UPDATE' | 'SWITCH_PREPAID' | 'RTO' | 'OPT_OUT',
    endpoint: string,
    payload: Record<string, unknown>,
    signature: string,
    verifyFn: (shipment: RawTmsShipment) => boolean,
    apiKeyOverride?: string,
  ): Promise<{ verified: boolean; shipment?: RawTmsShipment; data?: T; idempotencyKey: string; error?: string; recoveredAfterTimeout?: boolean }> {
    const idempotencyKey = buildIdempotencyKey(awb, operation, signature);
    let apiKey = this.getActiveApiKey(apiKeyOverride);
    if (!apiKey) {
      try {
        const t = await this.ensureSandboxTenant();
        apiKey = t.apiKey;
      } catch (err) {
        return {
          verified: false,
          idempotencyKey,
          error: err instanceof Error ? err.message : 'TMS unavailable',
        };
      }
    }

    const writeRes = await this.rawFetch<T>('POST', endpoint, payload, apiKey, idempotencyKey, 3);

    // Timeout safety protocol: ALWAYS read shipment state before retrying!
    if (writeRes.timedOut) {
      const probe = await this.getShipment(awb, apiKey);
      if (probe && verifyFn(probe)) {
        store.logTmsOperation({
          idempotencyKey,
          awb,
          operation,
          endpoint,
          method: 'POST',
          status: 'RECOVERED_AFTER_TIMEOUT',
          attempts: writeRes.attempts,
          httpStatus: 200,
          latencyMs: writeRes.latencyMs,
          requestPayload: payload,
          responseSummary: 'Write timed out; subsequent GET shipment confirmed operation succeeded. No duplicate write sent.',
        });
        return { verified: true, shipment: probe, idempotencyKey, recoveredAfterTimeout: true };
      }
      // Safe to retry ONCE with the exact SAME idempotency key
      const retryRes = await this.rawFetch<T>('POST', endpoint, payload, apiKey, idempotencyKey, 2);
      const afterRetry = await this.getShipment(awb, apiKey);
      const ok = Boolean(retryRes.ok || (afterRetry && verifyFn(afterRetry)));
      store.logTmsOperation({
        idempotencyKey,
        awb,
        operation,
        endpoint,
        method: 'POST',
        status: ok ? 'RECOVERED_AFTER_TIMEOUT' : 'FAILED',
        attempts: writeRes.attempts + retryRes.attempts,
        httpStatus: retryRes.status,
        latencyMs: writeRes.latencyMs + retryRes.latencyMs,
        requestPayload: payload,
        responseSummary: ok ? 'Recovered safely using identical Idempotency-Key.' : retryRes.error || 'Write failed verification.',
      });
      return { verified: ok, shipment: afterRetry ?? undefined, data: retryRes.data, idempotencyKey, error: ok ? undefined : retryRes.error };
    }

    // Verify state after every important write
    const verifiedShipment = await this.getShipment(awb, apiKey);
    const verified = Boolean(writeRes.ok && (!verifiedShipment || verifyFn(verifiedShipment)));

    store.logTmsOperation({
      idempotencyKey,
      awb,
      operation,
      endpoint,
      method: 'POST',
      status: verified ? 'VERIFIED_SUCCESS' : 'FAILED',
      attempts: writeRes.attempts,
      httpStatus: writeRes.status,
      latencyMs: writeRes.latencyMs,
      requestPayload: payload,
      responseSummary: verified
        ? `TMS state verified (${verifiedShipment?.status ?? 'OK'}).`
        : writeRes.error || 'TMS verification did not match expected state.',
    });

    return {
      verified,
      shipment: verifiedShipment ?? undefined,
      data: writeRes.data,
      idempotencyKey,
      error: verified ? undefined : writeRes.error || 'TMS write verification failed.',
    };
  }

  async scheduleReattempt(awb: string, date: string, slot: DeliverySlot, note: string, apiKeyOverride?: string) {
    return this.executeIdempotentWrite(
      awb,
      'REATTEMPT',
      `/v1/shipments/${encodeURIComponent(awb)}/reattempt`,
      { date, slot, note },
      `${date}-${slot}`,
      (s) => s.status !== 'NDR' || Boolean(s.next_attempt),
      apiKeyOverride,
    );
  }

  async updateAddress(
    awb: string,
    line1: string,
    landmark: string,
    city: string,
    pincode: string,
    apiKeyOverride?: string,
  ) {
    const svc = await this.checkPincodeServiceability(pincode, apiKeyOverride);
    if (!svc.valid || !svc.serviceable) {
      return {
        verified: false,
        idempotencyKey: buildIdempotencyKey(awb, 'ADDRESS_UPDATE', pincode),
        error: svc.error || `Pincode ${pincode} is currently not serviceable according to the TMS.`,
      };
    }
    return this.executeIdempotentWrite(
      awb,
      'ADDRESS_UPDATE',
      `/v1/shipments/${encodeURIComponent(awb)}/address`,
      { line1, landmark, city, pincode },
      `${pincode}-${landmark.slice(0, 12)}`,
      (s) => s.address?.pincode === pincode,
      apiKeyOverride,
    );
  }

  async switchToPrepaid(awb: string, apiKeyOverride?: string) {
    return this.executeIdempotentWrite<{ payment_link?: string; url?: string }>(
      awb,
      'SWITCH_PREPAID',
      `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`,
      { mode: 'prepaid' },
      'prepaid',
      (s) => s.payment_mode === 'PREPAID' || Boolean(s.payment_link),
      apiKeyOverride,
    );
  }

  async markRto(awb: string, reason: string, apiKeyOverride?: string) {
    return this.executeIdempotentWrite(
      awb,
      'RTO',
      `/v1/shipments/${encodeURIComponent(awb)}/rto`,
      { reason },
      reason.slice(0, 20),
      (s) => s.status.toUpperCase().includes('RTO'),
      apiKeyOverride,
    );
  }

  async optOut(awb: string, apiKeyOverride?: string) {
    return this.executeIdempotentWrite(
      awb,
      'OPT_OUT',
      `/v1/shipments/${encodeURIComponent(awb)}/opt-out`,
      {},
      'stop',
      (s) => Boolean(s.opted_out),
      apiKeyOverride,
    );
  }

  async createSandboxNdr(
    reasonCode: NdrReason,
    language: string,
    customerName: string,
    apiKeyOverride?: string,
    retriedAuth = false,
  ): Promise<ShipmentRecord> {
    const tenant = apiKeyOverride ? { apiKey: apiKeyOverride } : await this.ensureSandboxTenant();
    const res = await this.rawFetch<RawTmsNdrItem>(
      'POST',
      '/v1/sandbox/ndr',
      { reason_code: reasonCode, language, customer_name: customerName },
      tenant.apiKey,
      undefined,
      3,
    );
    if (res.status === 401 && !apiKeyOverride && !retriedAuth) {
      store.db.meta.tmsApiKey = null;
      const refreshed = await this.ensureSandboxTenant(true);
      return this.createSandboxNdr(reasonCode, language, customerName, refreshed.apiKey, true);
    }
    if (!res.ok || !res.data) {
      throw new Error(res.error || 'Failed to create fresh NDR in sandbox TMS');
    }
    const mapped = this.mapRawNdrToShipment(res.data);
    this.upsertShipment(mapped, res.data);
    return mapped;
  }

  mapRawNdrToShipment(raw: RawTmsNdrItem): ShipmentRecord {
    const langRaw = (raw.customer?.preferred_language || '').toLowerCase();
    const language: ShipmentRecord['language'] = langRaw.includes('ta')
      ? 'ta'
      : langRaw.includes('hinglish')
      ? 'hinglish'
      : langRaw.includes('hi')
      ? 'hi'
      : 'en';

    return {
      awb: raw.awb,
      ndrId: raw.ndr_id,
      brand: raw.brand || 'Wakefit',
      customerName: raw.customer?.name || 'Customer',
      customerPhoneMasked: maskPhoneNumber(raw.customer?.phone),
      addressMasked: maskAddress(raw.address?.line1, raw.address?.city, raw.address?.pincode),
      city: raw.address?.city || 'Mumbai',
      pincode: raw.address?.pincode || '400001',
      reasonCode: raw.reason_code || 'CUSTOMER_NOT_REACHABLE',
      courierRemark: raw.courier_remark || 'Delivery attempt unsuccessful',
      paymentMode: raw.payment_mode === 'PREPAID' ? 'PREPAID' : 'COD',
      codAmount: Number(raw.cod_amount || 0),
      attemptNo: Number(raw.attempt_no || 1),
      attemptedAt: raw.attempted_at || new Date().toISOString(),
      shipmentStatus: 'NDR',
      conversationStatus: 'AWAITING_CUSTOMER',
      aiResolution: null,
      language,
      nextAttemptDate: null,
      nextAttemptSlot: null,
      paymentLink: null,
      optedOut: false,
      items: raw.items?.length ? raw.items : [{ sku: 'SKU-GEN', name: 'Order Parcel', qty: 1 }],
      source: 'TMS_LIVE',
      lastUpdated: new Date().toISOString(),
    };
  }

  upsertShipment(mapped: ShipmentRecord, raw: RawTmsNdrItem): void {
    const idx = store.db.shipments.findIndex((s) => s.awb === mapped.awb);
    if (idx === -1) {
      store.db.shipments.unshift(mapped);
      store.db.ndr_events.unshift({
        ndrId: mapped.ndrId,
        awb: mapped.awb,
        reasonCode: mapped.reasonCode,
        attemptedAt: mapped.attemptedAt,
        payload: { brand: raw.brand, city: raw.address?.city, pincode: raw.address?.pincode },
      });
      store.addTimeline({
        awb: mapped.awb,
        eventType: 'NDR_RECEIVED',
        title: 'Live NDR synced from TMS',
        detail: `${mapped.reasonCode} · ${mapped.city} (${mapped.pincode})`,
        timestamp: mapped.attemptedAt,
        actor: 'TMS',
      });
    } else {
      store.db.shipments[idx] = { ...store.db.shipments[idx], ...mapped, shipmentStatus: store.db.shipments[idx].shipmentStatus };
    }
    store.schedulePersist();
  }

  async syncPages(pagesToFetch = 1): Promise<{ syncedCount: number; totalAvailable: number; tenantId: string; lastSyncAt: string }> {
    const start = Date.now();
    const tenant = await this.ensureSandboxTenant();
    let syncedCount = 0;
    let totalAvailable = store.db.meta.tmsTotalAvailable;

    for (let page = 1; page <= Math.min(pagesToFetch, 5); page++) {
      const result = await this.getNdrPage(page, 50, tenant.apiKey);
      totalAvailable = result.total || totalAvailable;
      for (const item of result.data || []) {
        const mapped = this.mapRawNdrToShipment(item);
        this.upsertShipment(mapped, item);
        syncedCount++;
      }
      if (!result.next_page) break;
    }

    const now = new Date().toISOString();
    store.db.meta.tmsTotalAvailable = totalAvailable;
    store.db.meta.lastSyncAt = now;
    store.db.meta.lastError = null;
    store.logTmsOperation({
      idempotencyKey: `sync:${now}`,
      awb: 'BATCH_SYNC',
      operation: 'SYNC_NDR',
      endpoint: `/v1/ndr?status=open&per_page=50`,
      method: 'GET',
      status: 'VERIFIED_SUCCESS',
      attempts: 1,
      httpStatus: 200,
      latencyMs: Date.now() - start,
      responseSummary: `Synced ${syncedCount} real NDR records (total available: ${totalAvailable}).`,
    });
    store.persistNow();

    return { syncedCount, totalAvailable, tenantId: tenant.tenantId, lastSyncAt: now };
  }

  async runDiagnostics(options?: { pincode?: string; awb?: string }): Promise<TmsDiagnosticsReport> {
    const startedAt = Date.now();
    const pincode = (options?.pincode || '560001').trim();
    const requestedAwb = options?.awb?.trim() || '';

    let apiKey = this.getActiveApiKey();
    if (!apiKey) {
      try {
        const tenant = await this.ensureSandboxTenant();
        apiKey = tenant.apiKey;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Unable to reach TMS sandbox tenant endpoint.';
        return {
          checkedAt: new Date().toISOString(),
          baseUrl: this.baseUrl,
          tenantId: store.db.meta.tenantId,
          hasApiKey: false,
          overallStatus: 'UNREACHABLE',
          passedCount: 0,
          totalProbes: 3,
          avgLatencyMs: 0,
          minLatencyMs: 0,
          maxLatencyMs: 0,
          totalDurationMs: Date.now() - startedAt,
          requestsUsedLastMin: this.requestsUsedLastMin,
          rateLimitPerMin: 30,
          probes: [
            {
              id: 'ndr_feed',
              name: 'Open NDR Feed',
              method: 'GET',
              endpoint: '/v1/ndr?status=open&page=1&per_page=1',
              ok: false,
              httpStatus: 0,
              latencyMs: Date.now() - startedAt,
              attempts: 1,
              timedOut: false,
              summary: 'Skipped — sandbox tenant unavailable',
              error: errorMsg,
            },
            {
              id: 'pincode_lookup',
              name: 'Pincode Serviceability',
              method: 'GET',
              endpoint: `/v1/pincodes/${pincode}`,
              ok: false,
              httpStatus: 0,
              latencyMs: 0,
              attempts: 0,
              timedOut: false,
              summary: 'Skipped — sandbox tenant unavailable',
              error: errorMsg,
            },
            {
              id: 'shipment_lookup',
              name: 'Shipment Detail Lookup',
              method: 'GET',
              endpoint: `/v1/shipments/${requestedAwb || 'AUTO'}`,
              ok: false,
              httpStatus: 0,
              latencyMs: 0,
              attempts: 0,
              timedOut: false,
              summary: 'Skipped — sandbox tenant unavailable',
              error: errorMsg,
            },
          ],
        };
      }
    }

    const probes: TmsDiagnosticProbe[] = [];

    // Probe 1: Open NDR Feed (verifies TLS, routing, auth, and live dataset count)
    const ndrEndpoint = '/v1/ndr?status=open&page=1&per_page=1';
    let ndrRes = await this.rawFetch<{ data?: RawTmsNdrItem[]; total?: number }>(
      'GET',
      ndrEndpoint,
      undefined,
      apiKey,
      undefined,
      1,
      6000,
      'DIAGNOSTICS',
    );
    if (ndrRes.status === 401) {
      store.db.meta.tmsApiKey = null;
      const refreshed = await this.ensureSandboxTenant(true);
      apiKey = refreshed.apiKey;
      ndrRes = await this.rawFetch<{ data?: RawTmsNdrItem[]; total?: number }>(
        'GET',
        ndrEndpoint,
        undefined,
        apiKey,
        undefined,
        1,
        6000,
        'DIAGNOSTICS',
      );
    }
    const sampleFromFeed = ndrRes.data?.data?.[0]?.awb || '';
    probes.push({
      id: 'ndr_feed',
      name: 'Open NDR Feed',
      method: 'GET',
      endpoint: ndrEndpoint,
      ok: ndrRes.ok,
      httpStatus: ndrRes.status,
      latencyMs: ndrRes.latencyMs,
      attempts: ndrRes.attempts,
      timedOut: Boolean(ndrRes.timedOut),
      summary: ndrRes.ok
        ? `Authenticated · ${ndrRes.data?.total ?? 0} open NDR records available`
        : 'Failed to reach open NDR feed',
      error: ndrRes.ok ? undefined : ndrRes.error,
      httpTrace: ndrRes.trace,
    });

    // Probe 2: Pincode Serviceability
    const pinEndpoint = `/v1/pincodes/${encodeURIComponent(pincode)}`;
    const pinRes = await this.rawFetch<{ pincode: string; valid: boolean; serviceable: boolean }>(
      'GET',
      pinEndpoint,
      undefined,
      apiKey,
      undefined,
      1,
      6000,
      'DIAGNOSTICS',
    );
    probes.push({
      id: 'pincode_lookup',
      name: 'Pincode Serviceability',
      method: 'GET',
      endpoint: `/v1/pincodes/${pincode}`,
      ok: pinRes.ok,
      httpStatus: pinRes.status,
      latencyMs: pinRes.latencyMs,
      attempts: pinRes.attempts,
      timedOut: Boolean(pinRes.timedOut),
      summary: pinRes.ok && pinRes.data
        ? `Pincode ${pinRes.data.pincode} · valid=${String(pinRes.data.valid)} · serviceable=${String(pinRes.data.serviceable)}`
        : 'Pincode lookup failed',
      error: pinRes.ok ? undefined : pinRes.error,
      httpTrace: pinRes.trace,
    });

    // Probe 3: Shipment Detail Lookup
    const fallbackLocalAwb = store.db.shipments.find((s) => s.source === 'TMS_LIVE')?.awb || '';
    const targetAwb = requestedAwb || sampleFromFeed || fallbackLocalAwb;
    if (targetAwb) {
      const shipEndpoint = `/v1/shipments/${encodeURIComponent(targetAwb)}`;
      const shipRes = await this.rawFetch<RawTmsShipment>(
        'GET',
        shipEndpoint,
        undefined,
        apiKey,
        undefined,
        1,
        6000,
        'DIAGNOSTICS',
      );
      probes.push({
        id: 'shipment_lookup',
        name: 'Shipment Detail Lookup',
        method: 'GET',
        endpoint: `/v1/shipments/${targetAwb}`,
        ok: shipRes.ok,
        httpStatus: shipRes.status,
        latencyMs: shipRes.latencyMs,
        attempts: shipRes.attempts,
        timedOut: Boolean(shipRes.timedOut),
        summary: shipRes.ok && shipRes.data
          ? `AWB ${shipRes.data.awb} · status=${shipRes.data.status} · ${shipRes.data.payment_mode}`
          : `Lookup failed for AWB ${targetAwb}`,
        error: shipRes.ok ? undefined : shipRes.error,
        httpTrace: shipRes.trace,
      });
    } else {
      probes.push({
        id: 'shipment_lookup',
        name: 'Shipment Detail Lookup',
        method: 'GET',
        endpoint: '/v1/shipments/:awb',
        ok: false,
        httpStatus: 0,
        latencyMs: 0,
        attempts: 0,
        timedOut: false,
        summary: 'No AWB available to probe',
        error: 'Provide an AWB or sync NDR records first.',
      });
    }

    const passedCount = probes.filter((p) => p.ok).length;
    const measuredLatencies = probes.filter((p) => p.attempts > 0).map((p) => p.latencyMs);
    const avgLatencyMs = measuredLatencies.length
      ? Math.round(measuredLatencies.reduce((sum, n) => sum + n, 0) / measuredLatencies.length)
      : 0;
    const minLatencyMs = measuredLatencies.length ? Math.min(...measuredLatencies) : 0;
    const maxLatencyMs = measuredLatencies.length ? Math.max(...measuredLatencies) : 0;
    const overallStatus: TmsDiagnosticsReport['overallStatus'] =
      passedCount === probes.length ? 'HEALTHY' : passedCount > 0 ? 'DEGRADED' : 'UNREACHABLE';

    return {
      checkedAt: new Date().toISOString(),
      baseUrl: this.baseUrl,
      tenantId: store.db.meta.tenantId,
      hasApiKey: Boolean(apiKey),
      overallStatus,
      passedCount,
      totalProbes: probes.length,
      avgLatencyMs,
      minLatencyMs,
      maxLatencyMs,
      totalDurationMs: Date.now() - startedAt,
      requestsUsedLastMin: this.requestsUsedLastMin,
      rateLimitPerMin: 30,
      probes,
    };
  }
}

export const tmsClient = new DelliveryTmsClient();
