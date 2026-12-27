import { useCallback, useEffect, useState } from 'react';
import { TmsDiagnosticsPanel } from '../components/TmsDiagnosticsPanel';
import { api } from '../services/api';
import type { TmsStatus } from '../types/ndr';

export function SettingsView() {
  const [status, setStatus] = useState<TmsStatus | null>(null);

  const refreshStatus = useCallback(() => {
    api.getTmsStatus().then(setStatus).catch(() => {});
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-white">Platform Settings & Architecture</h2>
        <p className="text-xs text-slate-400">Read-only environment status, live TMS endpoint diagnostics, privacy safeguards, and automated evaluation hook contracts</p>
      </div>

      <TmsDiagnosticsPanel
        baseUrl={status?.baseUrl}
        tenantId={status?.tenantId}
        rateLimitPerMin={status?.rateLimitPerMin}
        requestsUsedLastMin={status?.requestsUsedLastMin}
        onAfterRun={refreshStatus}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="surface-card p-5 space-y-3 text-xs">
          <h3 className="font-display text-base font-semibold text-white">Runtime Configuration</h3>
          <div className="divide-y divide-slate-800/80">
            <div className="flex justify-between py-2.5"><span className="text-slate-400">TMS Base URL</span><span className="font-mono text-slate-200">{status?.baseUrl ?? 'https://d2fx6o52qv8n2b.cloudfront.net'}</span></div>
            <div className="flex justify-between py-2.5"><span className="text-slate-400">Gemini Model</span><span className="font-mono text-cyan-300">{status?.geminiModel ?? 'gemini-helium'}</span></div>
            <div className="flex justify-between py-2.5"><span className="text-slate-400">Gemini Server Key</span><span className={status?.geminiConfigured ? 'text-[#22C55E]' : 'text-[#F59E0B]'}>{status?.geminiConfigured ? 'Configured via Secrets' : 'Not set (Rule Guard active)'}</span></div>
            <div className="flex justify-between py-2.5"><span className="text-slate-400">Evaluation Endpoints</span><span className={status?.evalEndpointsEnabled ? 'text-[#22C55E]' : 'text-[#EF4444]'}>{status?.evalEndpointsEnabled ? 'Enabled (ENABLE_EVAL_ENDPOINTS=true)' : 'Disabled'}</span></div>
            <div className="flex justify-between py-2.5"><span className="text-slate-400">PII Masking</span><span className="text-[#22C55E]">Enabled in UI, logs & Gemini prompts</span></div>
            <div className="flex justify-between py-2.5"><span className="text-slate-400">Local Spring Boot Project</span><span className="font-mono text-slate-300">Included in /backend (Java 21 + MongoDB)</span></div>
          </div>
        </div>

        <div className="surface-card p-5 space-y-3 text-xs">
          <h3 className="font-display text-base font-semibold text-white">Automated Evaluation Hooks</h3>
          <p className="text-slate-400 leading-relaxed">
            Both endpoints are live on this server and mirrored identically in the Java Spring Boot controller inside <span className="font-mono text-slate-200">backend/</span>.
          </p>
          <div className="rounded-lg border border-slate-800 bg-[#080B14] p-3 font-mono text-[11px] text-slate-300 space-y-1">
            <p className="text-[#06B6D4]">POST /api/eval/conversations</p>
            <p>{`{ "awb": "DLV...", "tms_api_key": "..." }`}</p>
            <p className="text-slate-500">{`→ { "conversation_id": "...", "messages": [{ "text": "..." }] }`}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#080B14] p-3 font-mono text-[11px] text-slate-300 space-y-1">
            <p className="text-[#8B5CF6]">POST /api/eval/conversations/:id/messages</p>
            <p>{`{ "text": "Customer message" }`}</p>
            <p className="text-slate-500">{`→ { "messages": [{ "text": "..." }] }`}</p>
          </div>
        </div>
      </div>

      <div className="surface-card p-5 space-y-2 text-xs text-slate-400 leading-relaxed">
        <h3 className="font-display text-base font-semibold text-white">Privacy & Operational Guardrails</h3>
        <p>Full customer phone numbers and exact street lines are masked before rendering in dashboard tables and scrubbed with redaction patterns before any outbound Gemini prompt.</p>
        <p>The agent never promises refunds, discounts, or free delivery, never messages opted-out customers, restricts reminders to one attempt, and validates every address pincode via the TMS before writing back.</p>
      </div>
    </div>
  );
}
