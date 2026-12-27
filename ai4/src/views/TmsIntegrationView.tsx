import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, PlusCircle, CheckCircle2, XCircle } from 'lucide-react';
import { api } from '../services/api';
import type { NdrReason, SupportedLanguage, TmsOperationLog, TmsStatus } from '../types/ndr';

interface TmsIntegrationViewProps {
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onDataChanged: () => void;
}

export function TmsIntegrationView({ onToast, onDataChanged }: TmsIntegrationViewProps) {
  const [status, setStatus] = useState<TmsStatus | null>(null);
  const [ops, setOps] = useState<TmsOperationLog[]>([]);
  const [syncPages, setSyncPages] = useState(1);
  const [busy, setBusy] = useState(false);

  const [pincode, setPincode] = useState('400013');
  const [pinResult, setPinResult] = useState<{ pincode: string; valid: boolean; serviceable: boolean; verifiedFromTms: boolean; error?: string } | null>(null);

  const [newReason, setNewReason] = useState<NdrReason>('ADDRESS_ISSUE');
  const [newLang, setNewLang] = useState<SupportedLanguage>('hi');
  const [newCustomer, setNewCustomer] = useState('Rohan Verma');

  const refresh = useCallback(async () => {
    try {
      const [st, opRes] = await Promise.all([api.getTmsStatus(), api.getTmsOperations()]);
      setStatus(st);
      setOps(opRes.data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load TMS status', 'error');
    }
  }, [onToast]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleProvision = async () => {
    setBusy(true);
    try {
      const t = await api.createTmsTenant();
      onToast(`Sandbox tenant ${t.tenantId} provisioned (${t.ndrEvents} NDR events)`, 'success');
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Tenant provisioning failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setBusy(true);
    try {
      const res = await api.syncTmsNdr(syncPages);
      onToast(`Synced ${res.syncedCount} real NDR records from TMS`, 'success');
      await refresh();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'TMS sync failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinResult(null);
    try {
      const res = await api.checkPincode(pincode);
      setPinResult(res);
      refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid pincode', 'error');
    }
  };

  const handleCreateNdr = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.createSandboxNdr(newReason, newLang, newCustomer);
      onToast(`Created live sandbox NDR ${res.shipment.awb}`, 'success');
      await refresh();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not create sandbox NDR', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-white">Dellivery TMS Integration</h2>
        <p className="text-xs text-slate-400">Live sandbox API client with 30 req/min rate limiting, exponential backoff, Idempotency-Key headers, and post-timeout verification</p>
      </div>

      {/* Status Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card p-4">
          <p className="text-xs text-slate-400">Sandbox Connection</p>
          <p className={`mt-1.5 text-lg font-semibold ${status?.connected ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`}>
            {status?.connected ? 'Connected' : 'Not Provisioned'}
          </p>
          <p className="mt-1 text-[11px] font-mono text-slate-500 truncate">{status?.tenantId || 'Click provision to start'}</p>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs text-slate-400">Rate Budget</p>
          <p className="mt-1.5 font-mono text-lg font-semibold text-white tabular-nums">
            {status?.requestsUsedLastMin ?? 0} / {status?.rateLimitPerMin ?? 30} rpm
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Sliding-window throttle active</p>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs text-slate-400">Live Synced NDRs</p>
          <p className="mt-1.5 font-mono text-lg font-semibold text-[#06B6D4] tabular-nums">
            {status?.totalSyncedRecords ?? 0} / {status?.totalAvailableInTms ?? 2000}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">50 records per page</p>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs text-slate-400">Gemini Agent</p>
          <p className={`mt-1.5 text-lg font-semibold ${status?.geminiConfigured ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`}>
            {status?.geminiConfigured ? 'Configured' : 'Key Required'}
          </p>
          <p className="mt-1 text-[11px] font-mono text-slate-500">{status?.geminiModel || 'gemini-helium'}</p>
        </div>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="surface-card p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-white">Tenant & Paginated Sync</h3>
          <p className="text-xs text-slate-400">Base endpoint: <span className="font-mono text-slate-300">{status?.baseUrl}</span></p>
          <div className="flex items-center gap-2">
            <label htmlFor="sync-pages" className="text-xs text-slate-300">Pages (×50):</label>
            <select
              id="sync-pages"
              value={syncPages}
              onChange={(e) => setSyncPages(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-[#080B14] px-2.5 py-1.5 text-xs text-white"
            >
              <option value={1}>1 page (50)</option>
              <option value={2}>2 pages (100)</option>
              <option value={3}>3 pages (150)</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleSync}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              Sync NDRs
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleProvision}
              className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              New Sandbox Tenant
            </button>
          </div>
        </div>

        <form onSubmit={handleCheckPin} className="surface-card p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-white">Pincode Serviceability Check</h3>
          <p className="text-xs text-slate-400">Always verified via <span className="font-mono text-slate-300">GET /v1/pincodes/:pin</span> before updating addresses.</p>
          <div className="flex gap-2">
            <input
              type="text"
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit pincode"
              aria-label="Pincode to check"
              className="flex-1 rounded-lg border border-slate-700 bg-[#080B14] px-3 py-2 text-xs font-mono text-white"
            />
            <button type="submit" className="rounded-lg bg-[#06B6D4] px-3.5 py-2 text-xs font-semibold text-[#080B14] hover:bg-cyan-400 cursor-pointer">
              Verify
            </button>
          </div>
          {pinResult && (
            <div className={`flex items-center gap-2 text-xs ${pinResult.serviceable ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
              {pinResult.serviceable ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
              <span>
                {pinResult.pincode}: {pinResult.serviceable ? 'Serviceable' : 'Not Serviceable'}
                {pinResult.error ? ` (${pinResult.error})` : ''}
              </span>
            </div>
          )}
        </form>

        <form onSubmit={handleCreateNdr} className="surface-card p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-white">Create Fresh Sandbox NDR</h3>
          <input
            type="text"
            value={newCustomer}
            onChange={(e) => setNewCustomer(e.target.value)}
            placeholder="Customer name"
            aria-label="Customer name for test NDR"
            className="w-full rounded-lg border border-slate-700 bg-[#080B14] px-3 py-1.5 text-xs text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Failure reason for test NDR"
              value={newReason}
              onChange={(e) => setNewReason(e.target.value as NdrReason)}
              className="rounded-lg border border-slate-700 bg-[#080B14] px-2 py-1.5 text-xs text-slate-200"
            >
              <option value="CUSTOMER_NOT_REACHABLE">Not Reachable</option>
              <option value="ADDRESS_ISSUE">Address Issue</option>
              <option value="COD_NOT_READY">COD Not Ready</option>
              <option value="CUSTOMER_REFUSED">Refused</option>
              <option value="CUSTOMER_NOT_ORDERED">Not Ordered</option>
            </select>
            <select
              aria-label="Language for test NDR"
              value={newLang}
              onChange={(e) => setNewLang(e.target.value as SupportedLanguage)}
              className="rounded-lg border border-slate-700 bg-[#080B14] px-2 py-1.5 text-xs text-slate-200"
            >
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="hinglish">Hinglish</option>
              <option value="ta">Tamil</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#8B5CF6]/60 px-3.5 py-2 text-xs font-medium text-violet-300 hover:bg-[#8B5CF6]/15 cursor-pointer"
          >
            <PlusCircle className="h-3.5 w-3.5" /> Create Live NDR
          </button>
        </form>
      </div>

      {/* Operations Audit Table */}
      <div className="surface-card overflow-hidden">
        <div className="border-b border-slate-800 px-5 py-4">
          <h3 className="font-display text-sm font-semibold text-white">Idempotent TMS Operations Log</h3>
          <p className="text-xs text-slate-400">Tracks Idempotency-Key headers, retries, HTTP codes, and timeout recovery probes</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0C1220] text-slate-400">
                <th className="px-4 py-2.5 font-medium">Operation</th>
                <th className="px-4 py-2.5 font-medium">AWB</th>
                <th className="px-4 py-2.5 font-medium">Idempotency Key</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Attempts</th>
                <th className="px-4 py-2.5 font-medium text-right">Latency</th>
                <th className="px-4 py-2.5 font-medium">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {ops.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No TMS operations recorded yet.</td></tr>
              ) : (
                ops.slice(0, 25).map((op) => (
                  <tr key={op.id} className="hover:bg-slate-800/35">
                    <td className="px-4 py-2.5 font-mono text-slate-200 whitespace-nowrap">{op.operation}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-300 whitespace-nowrap">{op.awb}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 max-w-[200px] truncate">{op.idempotencyKey}</td>
                    <td className={`px-4 py-2.5 font-medium whitespace-nowrap ${
                      op.status === 'VERIFIED_SUCCESS' ? 'text-[#22C55E]' : op.status === 'RECOVERED_AFTER_TIMEOUT' ? 'text-[#06B6D4]' : 'text-[#EF4444]'
                    }`}>
                      {op.status.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-300">{op.attempts}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400">{op.latencyMs}ms</td>
                    <td className="px-4 py-2.5 text-slate-400 max-w-[280px] truncate">{op.responseSummary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
