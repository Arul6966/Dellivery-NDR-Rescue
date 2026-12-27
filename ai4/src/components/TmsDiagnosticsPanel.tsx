import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Gauge,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Server,
  Trash2,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import type { TmsDiagnosticProbe, TmsDiagnosticsReport, TmsHttpTrace } from '../types/ndr';

interface Props {
  baseUrl?: string;
  tenantId?: string | null;
  rateLimitPerMin?: number;
  requestsUsedLastMin?: number;
  onAfterRun?: () => void;
}

const STATUS_META: Record<
  TmsDiagnosticsReport['overallStatus'],
  { label: string; textClass: string; borderClass: string; bgClass: string }
> = {
  HEALTHY: {
    label: 'Healthy',
    textClass: 'text-[#22C55E]',
    borderClass: 'border-[#22C55E]/30',
    bgClass: 'bg-[#22C55E]/10',
  },
  DEGRADED: {
    label: 'Degraded',
    textClass: 'text-[#F59E0B]',
    borderClass: 'border-[#F59E0B]/30',
    bgClass: 'bg-[#F59E0B]/10',
  },
  UNREACHABLE: {
    label: 'Unreachable',
    textClass: 'text-[#EF4444]',
    borderClass: 'border-[#EF4444]/30',
    bgClass: 'bg-[#EF4444]/10',
  },
};

function getLatencyColor(ok: boolean, latencyMs: number): string {
  if (!ok) return 'bg-[#EF4444]';
  if (latencyMs <= 450) return 'bg-[#22C55E]';
  if (latencyMs <= 1200) return 'bg-[#F59E0B]';
  return 'bg-[#EF4444]';
}

function getLatencyTextClass(ok: boolean, latencyMs: number): string {
  if (!ok) return 'text-[#EF4444]';
  if (latencyMs <= 450) return 'text-[#22C55E]';
  if (latencyMs <= 1200) return 'text-[#F59E0B]';
  return 'text-[#EF4444]';
}

function getHttpStatusClass(trace: TmsHttpTrace): string {
  if (trace.ok) return 'text-[#22C55E] bg-[#22C55E]/10 border-[#22C55E]/30';
  if (trace.httpStatus === 429 || trace.timedOut) return 'text-[#F59E0B] bg-[#F59E0B]/10 border-[#F59E0B]/30';
  return 'text-[#EF4444] bg-[#EF4444]/10 border-[#EF4444]/30';
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export function TmsDiagnosticsPanel({
  baseUrl,
  tenantId,
  rateLimitPerMin = 30,
  requestsUsedLastMin = 0,
  onAfterRun,
}: Props) {
  const [pincode, setPincode] = useState('560001');
  const [awb, setAwb] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<TmsDiagnosticsReport | null>(null);
  const [history, setHistory] = useState<TmsDiagnosticsReport[]>([]);

  // Real-time HTTP Request & Response Inspector state
  const [traces, setTraces] = useState<TmsHttpTrace[]>([]);
  const [livePolling, setLivePolling] = useState(true);
  const [loadingTraces, setLoadingTraces] = useState(false);
  const [traceFilter, setTraceFilter] = useState<'ALL' | 'ERRORS' | 'OK'>('ALL');
  const [traceSearch, setTraceSearch] = useState('');
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchTraces = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoadingTraces(true);
    try {
      const res = await api.getTmsHttpTraces();
      setTraces(res.data || []);
    } catch {
      // Keep last known trace list on transient polling errors
    } finally {
      if (showSpinner) setLoadingTraces(false);
    }
  }, []);

  useEffect(() => {
    fetchTraces(false);
  }, [fetchTraces]);

  useEffect(() => {
    if (!livePolling) return;
    const timer = window.setInterval(() => {
      fetchTraces(false);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [livePolling, fetchTraces]);

  async function handleRun() {
    setError(null);
    const trimmedPin = pincode.trim();
    const trimmedAwb = awb.trim();
    if (trimmedPin && !/^[1-9]\d{5}$/.test(trimmedPin)) {
      setError('Enter a valid 6-digit Indian pincode (e.g., 560001).');
      return;
    }
    if (trimmedAwb && !/^[A-Za-z0-9_-]{3,64}$/.test(trimmedAwb)) {
      setError('AWB must be 3–64 letters, numbers, hyphens, or underscores.');
      return;
    }

    setRunning(true);
    try {
      const result = await api.runTmsDiagnostics({
        pincode: trimmedPin || undefined,
        awb: trimmedAwb || undefined,
      });
      setReport(result);
      setHistory((prev) => [result, ...prev].slice(0, 5));
      await fetchTraces(false);
      // Auto-expand the first failing trace so connection failures jump right out
      const firstFailed = result.probes.find((p) => !p.ok && p.httpTrace)?.httpTrace;
      if (firstFailed) setExpandedTraceId(firstFailed.id);
      onAfterRun?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostics request failed.');
    } finally {
      setRunning(false);
    }
  }

  async function handleClearTraces() {
    try {
      await api.clearTmsHttpTraces();
      setTraces([]);
      setExpandedTraceId(null);
    } catch {
      // Ignore clear failure
    }
  }

  function handleCopy(key: string, value: string) {
    navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    }).catch(() => {});
  }

  const failedTraceCount = useMemo(() => traces.filter((t) => !t.ok).length, [traces]);
  const filteredTraces = useMemo(() => {
    const q = traceSearch.trim().toLowerCase();
    return traces.filter((t) => {
      if (traceFilter === 'ERRORS' && t.ok) return false;
      if (traceFilter === 'OK' && !t.ok) return false;
      if (!q) return true;
      return (
        t.endpoint.toLowerCase().includes(q) ||
        t.method.toLowerCase().includes(q) ||
        String(t.httpStatus).includes(q) ||
        (t.error || '').toLowerCase().includes(q) ||
        t.source.toLowerCase().includes(q)
      );
    });
  }, [traces, traceFilter, traceSearch]);

  const activeMeta = report ? STATUS_META[report.overallStatus] : null;
  const effectiveUsed = report ? report.requestsUsedLastMin : requestsUsedLastMin;
  const effectiveLimit = report ? report.rateLimitPerMin : rateLimitPerMin;
  const activeTenant = report?.tenantId ?? tenantId;

  return (
    <div className="surface-card p-5 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Activity className="h-4 w-4 text-[#06B6D4]" />
            <h3 className="font-display text-base font-semibold text-white">TMS API Diagnostics</h3>
            {activeMeta ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${activeMeta.bgClass} ${activeMeta.borderClass} ${activeMeta.textClass}`}
              >
                {report?.overallStatus === 'HEALTHY' && <CheckCircle2 className="h-3 w-3" />}
                {report?.overallStatus === 'DEGRADED' && <AlertTriangle className="h-3 w-3" />}
                {report?.overallStatus === 'UNREACHABLE' && <XCircle className="h-3 w-3" />}
                {activeMeta.label}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/60 px-2.5 py-0.5 text-[11px] text-slate-400">
                Ready to probe
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Runs 3 read-only connectivity &amp; latency probes against{' '}
            <span className="font-mono text-slate-300">{report?.baseUrl ?? baseUrl ?? 'https://d2fx6o52qv8n2b.cloudfront.net'}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            <span>Test Pincode</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="560001"
              className="w-28 rounded-lg border border-slate-700/80 bg-[#080B14] px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-[#06B6D4] focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            <span>Target AWB (optional)</span>
            <input
              type="text"
              maxLength={64}
              value={awb}
              onChange={(e) => setAwb(e.target.value)}
              placeholder="Auto-detect"
              className="w-36 rounded-lg border border-slate-700/80 bg-[#080B14] px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-[#06B6D4] focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] px-4 py-1.5 text-xs font-semibold text-white shadow-lg shadow-[#8B5CF6]/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {running ? 'Probing TMS…' : 'Run Diagnostics'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-red-200">
          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary Metrics Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800/80 bg-[#080B14]/80 p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Server className="h-3.5 w-3.5 text-[#8B5CF6]" />
            Probes Passed
          </div>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">
            {report ? `${report.passedCount}/${report.totalProbes}` : '—'}
          </p>
          <p className="text-[11px] text-slate-500">
            {activeTenant ? `Tenant ${activeTenant}` : 'Auto-provisions if needed'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800/80 bg-[#080B14]/80 p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Gauge className="h-3.5 w-3.5 text-[#06B6D4]" />
            Avg Latency
          </div>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">
            {report ? `${report.avgLatencyMs} ms` : '—'}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {report ? `Min ${report.minLatencyMs} ms · Max ${report.maxLatencyMs} ms` : 'First-attempt RTT'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800/80 bg-[#080B14]/80 p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Clock className="h-3.5 w-3.5 text-[#22C55E]" />
            Total Duration
          </div>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">
            {report ? `${report.totalDurationMs} ms` : '—'}
          </p>
          <p className="text-[11px] text-slate-500">
            {report ? `Checked ${formatTime(report.checkedAt)}` : 'Not run yet'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800/80 bg-[#080B14]/80 p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Activity className="h-3.5 w-3.5 text-[#F59E0B]" />
            Rate Window
          </div>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-white">
            {effectiveUsed}/{effectiveLimit}
          </p>
          <p className="text-[11px] text-slate-500">Requests used last min</p>
        </div>
      </div>

      {/* Probe Breakdown */}
      {!report && !running ? (
        <div className="rounded-lg border border-dashed border-slate-800 bg-[#080B14]/50 px-4 py-6 text-center text-xs text-slate-400">
          Click <span className="font-medium text-slate-200">Run Diagnostics</span> to measure live HTTP status and round-trip latency across the NDR feed, pincode lookup, and shipment detail endpoints.
        </div>
      ) : (
        <div className="space-y-2.5">
          {(running && !report
            ? [
                { id: 'ndr_feed', name: 'Open NDR Feed', endpoint: '/v1/ndr?status=open&page=1&per_page=1' },
                { id: 'pincode_lookup', name: 'Pincode Serviceability', endpoint: `/v1/pincodes/${pincode || '560001'}` },
                { id: 'shipment_lookup', name: 'Shipment Detail Lookup', endpoint: `/v1/shipments/${awb || 'AUTO'}` },
              ]
            : report?.probes ?? []
          ).map((item) => {
            const isSkeleton = running && !report;
            const probe = item as TmsDiagnosticProbe;
            const barWidth = isSkeleton ? 0 : Math.min(100, Math.max(4, Math.round((probe.latencyMs / 2000) * 100)));

            return (
              <div
                key={item.id}
                className="rounded-lg border border-slate-800/80 bg-[#080B14]/70 px-4 py-3 text-xs transition hover:border-slate-700"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {isSkeleton ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#06B6D4]" />
                      ) : probe.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E]" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-[#EF4444]" />
                      )}
                      <span className="font-medium text-white">{item.name}</span>
                      <span className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                        GET
                      </span>
                      <span className="truncate font-mono text-[11px] text-slate-400">{item.endpoint}</span>
                    </div>
                    {!isSkeleton && (
                      <p className={probe.ok ? 'pl-5 text-[11px] text-slate-400' : 'pl-5 text-[11px] text-red-300'}>
                        {probe.ok ? probe.summary : `${probe.summary}${probe.error ? ` — ${probe.error}` : ''}`}
                      </p>
                    )}
                  </div>

                  {!isSkeleton && (
                    <div className="flex shrink-0 items-center gap-4 pl-5 sm:pl-0">
                      <div className="text-right">
                        <p className="font-mono text-[11px] text-slate-300">
                          HTTP {probe.httpStatus || 'ERR'}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {probe.timedOut ? 'Timed out' : `${probe.attempts} attempt${probe.attempts === 1 ? '' : 's'}`}
                        </p>
                      </div>
                      <div className="w-28 space-y-1">
                        <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                          <span className="text-slate-500">RTT</span>
                          <span className={getLatencyTextClass(probe.ok, probe.latencyMs)}>{probe.latencyMs} ms</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${getLatencyColor(probe.ok, probe.latencyMs)}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Session Run History */}
      {history.length > 1 && (
        <div className="border-t border-slate-800/80 pt-3">
          <p className="mb-2 text-[11px] font-medium text-slate-400">Recent Diagnostic Runs (this session)</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {history.map((run, idx) => {
              const meta = STATUS_META[run.overallStatus];
              const maxAvg = Math.max(400, ...history.map((h) => h.avgLatencyMs));
              const sparkPct = Math.min(100, Math.max(8, Math.round((run.avgLatencyMs / maxAvg) * 100)));
              return (
                <button
                  key={`${run.checkedAt}-${idx}`}
                  type="button"
                  onClick={() => setReport(run)}
                  className={`rounded-lg border px-2.5 py-2 text-left text-[11px] transition ${
                    report?.checkedAt === run.checkedAt
                      ? 'border-[#06B6D4]/60 bg-[#06B6D4]/10'
                      : 'border-slate-800 bg-[#080B14]/60 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-slate-300">{formatTime(run.checkedAt)}</span>
                    <span className={`font-medium ${meta.textClass}`}>
                      {run.passedCount}/{run.totalProbes}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono tabular-nums text-white">{run.avgLatencyMs} ms avg</p>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full ${
                        run.overallStatus === 'HEALTHY'
                          ? 'bg-[#22C55E]'
                          : run.overallStatus === 'DEGRADED'
                          ? 'bg-[#F59E0B]'
                          : 'bg-[#EF4444]'
                      }`}
                      style={{ width: `${sparkPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Real-Time HTTP Request & Response Inspector */}
      <div className="border-t border-slate-800/80 pt-5 space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-display text-sm font-semibold text-white">HTTP Request &amp; Response Inspector</h4>
              <span className="font-mono text-[11px] text-slate-400">
                {traces.length} captured{failedTraceCount > 0 ? ` · ` : ''}
                {failedTraceCount > 0 && <span className="text-[#EF4444]">{failedTraceCount} failed</span>}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Click any row to inspect sanitized request headers, response headers, and body preview. Authorization tokens and PII are redacted server-side.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLivePolling((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                livePolling
                  ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]'
                  : 'border-slate-700 bg-[#080B14] text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${livePolling ? 'bg-[#22C55E] animate-pulse' : 'bg-slate-500'}`} />
              {livePolling ? 'Live (3s)' : 'Paused'}
            </button>
            <button
              type="button"
              onClick={() => fetchTraces(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#080B14] px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-slate-600 hover:text-white"
            >
              <RefreshCw className={`h-3 w-3 ${loadingTraces ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleClearTraces}
              disabled={traces.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#080B14] px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-[#EF4444]/50 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex w-fit rounded-lg border border-slate-800 bg-[#080B14] p-0.5 text-[11px]">
            {(
              [
                { id: 'ALL', label: `All (${traces.length})` },
                { id: 'ERRORS', label: `Failures (${failedTraceCount})` },
                { id: 'OK', label: `2xx OK (${traces.length - failedTraceCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTraceFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  traceFilter === tab.id
                    ? tab.id === 'ERRORS'
                      ? 'bg-[#EF4444]/20 text-red-200'
                      : 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={traceSearch}
              onChange={(e) => setTraceSearch(e.target.value)}
              placeholder="Filter endpoint, status, or error…"
              className="w-full rounded-lg border border-slate-800 bg-[#080B14] py-1.5 pl-8 pr-3 text-[11px] text-slate-200 placeholder:text-slate-600 focus:border-[#06B6D4] focus:outline-none"
            />
          </div>
        </div>

        {/* Inspector Table */}
        <div className="overflow-x-auto rounded-lg border border-slate-800/80 bg-[#080B14]/70">
          <table className="w-full min-w-[740px] border-collapse text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-800/90 bg-slate-900/50 text-[10px] uppercase tracking-wider text-slate-400">
                <th className="w-8 px-2.5 py-2" aria-label="Expand" />
                <th className="px-2.5 py-2 font-medium">Time</th>
                <th className="px-2.5 py-2 font-medium">Method</th>
                <th className="px-2.5 py-2 font-medium">Endpoint</th>
                <th className="px-2.5 py-2 font-medium">Status</th>
                <th className="px-2.5 py-2 font-medium text-right">Latency</th>
                <th className="px-2.5 py-2 font-medium text-center">Try</th>
                <th className="px-2.5 py-2 font-medium">Source / Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredTraces.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                    {traces.length === 0
                      ? 'No outbound TMS HTTP requests captured yet. Click Run Diagnostics or trigger a TMS sync to populate live traces.'
                      : 'No requests match the current filter.'}
                  </td>
                </tr>
              ) : (
                filteredTraces.map((trace) => {
                  const isExpanded = expandedTraceId === trace.id;
                  return (
                    <Fragment key={trace.id}>
                      <tr
                        onClick={() => setExpandedTraceId(isExpanded ? null : trace.id)}
                        className={`cursor-pointer transition ${
                          isExpanded ? 'bg-slate-800/40' : 'hover:bg-slate-900/50'
                        }`}
                      >
                        <td className="px-2.5 py-2.5 text-slate-500">
                          {isExpanded ? <ChevronDown className="h-3.5 w-3.5 text-[#06B6D4]" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 font-mono tabular-nums text-slate-300">
                          {formatTime(trace.startedAt)}
                        </td>
                        <td className="px-2.5 py-2.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                              trace.method === 'POST'
                                ? 'bg-[#8B5CF6]/15 text-violet-300'
                                : 'bg-[#06B6D4]/15 text-cyan-300'
                            }`}
                          >
                            {trace.method}
                          </span>
                        </td>
                        <td className="max-w-[260px] truncate px-2.5 py-2.5 font-mono text-slate-200" title={trace.url}>
                          {trace.endpoint}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5">
                          <span className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${getHttpStatusClass(trace)}`}>
                            {trace.httpStatus > 0 ? trace.httpStatus : 'NET ERR'}
                            {trace.timedOut ? ' TIMEOUT' : ''}
                          </span>
                        </td>
                        <td className={`whitespace-nowrap px-2.5 py-2.5 text-right font-mono tabular-nums ${getLatencyTextClass(trace.ok, trace.latencyMs)}`}>
                          {trace.latencyMs} ms
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-mono tabular-nums text-slate-400">
                          #{trace.attempts}
                        </td>
                        <td className="max-w-[220px] truncate px-2.5 py-2.5">
                          {trace.ok ? (
                            <span className="text-slate-400">{trace.source === 'DIAGNOSTICS' ? 'Diagnostics probe' : 'Live TMS call'}</span>
                          ) : (
                            <span className="text-red-300" title={trace.error}>
                              {trace.error || 'Request failed'}
                            </span>
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#05070D]">
                          <td colSpan={8} className="p-0">
                            <div className="grid grid-cols-1 gap-4 border-t border-slate-800/70 p-4 lg:grid-cols-2">
                              {/* Request Column */}
                              <div className="space-y-2.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#06B6D4]">
                                    Request Details
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleCopy(
                                        `${trace.id}-req`,
                                        JSON.stringify(
                                          {
                                            method: trace.method,
                                            url: trace.url,
                                            headers: trace.requestHeaders,
                                            body: trace.requestBody ? JSON.parse(trace.requestBody) : null,
                                          },
                                          null,
                                          2,
                                        ),
                                      );
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-slate-700/80 px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-slate-500 hover:text-white"
                                  >
                                    {copiedKey === `${trace.id}-req` ? (
                                      <>
                                        <Check className="h-3 w-3 text-[#22C55E]" />
                                        Copied
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" />
                                        Copy JSON
                                      </>
                                    )}
                                  </button>
                                </div>

                                <div className="rounded-lg border border-slate-800 bg-[#080B14] p-2.5 font-mono text-[10px] text-slate-300 space-y-1.5">
                                  <div className="break-all">
                                    <span className="text-slate-500">URL: </span>
                                    <span className="text-slate-100">{trace.method} {trace.url}</span>
                                  </div>
                                  <div className="border-t border-slate-800/80 pt-1.5">
                                    <p className="mb-1 text-slate-500">Headers (sanitized)</p>
                                    {Object.entries(trace.requestHeaders).map(([k, v]) => (
                                      <div key={k} className="break-all">
                                        <span className="text-cyan-300">{k}:</span> <span>{v}</span>
                                      </div>
                                    ))}
                                  </div>
                                  {trace.requestBody && (
                                    <div className="border-t border-slate-800/80 pt-1.5">
                                      <p className="mb-1 text-slate-500">Body</p>
                                      <pre className="max-h-36 overflow-auto whitespace-pre-wrap text-slate-200">
                                        {trace.requestBody}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Response Column */}
                              <div className="space-y-2.5">
                                <div className="flex items-center justify-between">
                                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${trace.ok ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                                    Response Details
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleCopy(
                                        `${trace.id}-res`,
                                        trace.responseBodyPreview || trace.error || `HTTP ${trace.httpStatus}`,
                                      );
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-slate-700/80 px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-slate-500 hover:text-white"
                                  >
                                    {copiedKey === `${trace.id}-res` ? (
                                      <>
                                        <Check className="h-3 w-3 text-[#22C55E]" />
                                        Copied
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" />
                                        Copy Body
                                      </>
                                    )}
                                  </button>
                                </div>

                                <div className="rounded-lg border border-slate-800 bg-[#080B14] p-2.5 font-mono text-[10px] text-slate-300 space-y-1.5">
                                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                                    <span>
                                      <span className="text-slate-500">Status: </span>
                                      <span className={trace.ok ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                                        {trace.httpStatus > 0 ? `HTTP ${trace.httpStatus}` : 'Network Error'}
                                        {trace.timedOut ? ' (Timed out)' : ''}
                                      </span>
                                    </span>
                                    <span>
                                      <span className="text-slate-500">RTT: </span>
                                      <span className="text-slate-100">{trace.latencyMs} ms</span>
                                    </span>
                                    <span>
                                      <span className="text-slate-500">Attempt: </span>
                                      <span className="text-slate-100">#{trace.attempts}</span>
                                    </span>
                                  </div>

                                  {Object.keys(trace.responseHeaders).length > 0 && (
                                    <div className="border-t border-slate-800/80 pt-1.5">
                                      <p className="mb-1 text-slate-500">Response Headers</p>
                                      <div className="max-h-24 overflow-auto space-y-0.5">
                                        {Object.entries(trace.responseHeaders).map(([k, v]) => (
                                          <div key={k} className="break-all">
                                            <span className="text-violet-300">{k}:</span> <span>{v}</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  <div className="border-t border-slate-800/80 pt-1.5">
                                    <p className="mb-1 text-slate-500">Body Preview (PII &amp; secrets masked)</p>
                                    {trace.responseBodyPreview ? (
                                      <pre className="max-h-44 overflow-auto whitespace-pre-wrap text-slate-200">
                                        {trace.responseBodyPreview}
                                      </pre>
                                    ) : (
                                      <p className="text-red-300">
                                        {trace.error || 'No response body received.'}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
