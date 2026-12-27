import { useCallback, useEffect, useState } from 'react';
import { MessageSquare, RotateCcw, Search, UserCheck } from 'lucide-react';
import { api } from '../services/api';
import { LANGUAGE_LABELS, OUTCOME_LABELS, REASON_LABELS } from '../lib/ndrRules';
import type { AppRoute, ConversationRecord } from '../types/ndr';

interface ConversationsViewProps {
  mode: 'all' | 'takeover';
  onNavigate: (route: AppRoute, awb?: string) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function ConversationsAndTakeoverView({ mode, onNavigate, onToast }: ConversationsViewProps) {
  const [items, setItems] = useState<ConversationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(mode === 'takeover' ? 'HUMAN_TAKEOVER' : '');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getConversations({
        status: mode === 'takeover' ? undefined : statusFilter || undefined,
        requiresHuman: mode === 'takeover' ? true : undefined,
        search: search.trim() || undefined,
      });
      setItems(res.data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load conversations', 'error');
    } finally {
      setLoading(false);
    }
  }, [mode, statusFilter, search, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleToggle = async (c: ConversationRecord) => {
    try {
      if (c.aiPaused) {
        await api.resumeConversation(c.id);
        onToast(`Resumed AI for ${c.awb}`, 'success');
      } else {
        await api.takeoverConversation(c.id);
        onToast(`Paused AI and assigned ${c.awb} to operator`, 'info');
      }
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            {mode === 'takeover' ? 'Human Takeover Queue' : 'AI Customer Conversations'}
          </h2>
          <p className="text-xs text-slate-400">
            {mode === 'takeover'
              ? 'Escalated threads requiring operator review, manual replies, or policy overrides'
              : 'Inspect all automated multilingual conversations, confidence scores, and AI token costs'}
          </p>
        </div>
        <span className="text-xs font-mono text-slate-400 tabular-nums">{items.length} threads</span>
      </div>

      <div className="surface-card p-4 flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1 flex items-center">
          <span className="sr-only">Search conversations</span>
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by AWB, customer, or brand..."
            className="w-full rounded-lg border border-slate-700 bg-[#080B14] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500"
          />
        </label>
        {mode === 'all' && (
          <select
            aria-label="Filter by conversation status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#080B14] px-3 py-2 text-xs text-slate-200"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="AWAITING_CUSTOMER">Awaiting Customer</option>
            <option value="RESOLVED">Resolved</option>
            <option value="HUMAN_TAKEOVER">Human Takeover</option>
            <option value="OPTED_OUT">Opted Out</option>
          </select>
        )}
      </div>

      <div className="surface-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0C1220] text-slate-400">
                <th className="px-4 py-3 font-medium">AWB / Customer</th>
                <th className="px-4 py-3 font-medium">Reason</th>
                <th className="px-4 py-3 font-medium">Language</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">AI Outcome & Confidence</th>
                <th className="px-4 py-3 font-medium text-right">AI Cost</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}><td colSpan={7} className="px-4 py-3"><div className="h-4 w-full rounded skeleton" /></td></tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-400">
                    {mode === 'takeover'
                      ? 'No escalated conversations right now. All threads are handled normally.'
                      : 'No conversations match your filter.'}
                  </td>
                </tr>
              ) : (
                items.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">{c.customerName}</div>
                      <div className="font-mono text-[11px] text-slate-500">{c.awb} · {c.brand}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{REASON_LABELS[c.reasonCode]}</td>
                    <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{LANGUAGE_LABELS[c.language]}</td>
                    <td className={`px-4 py-3 font-medium whitespace-nowrap ${
                      c.status === 'HUMAN_TAKEOVER' ? 'text-[#F59E0B]' : c.status === 'OPTED_OUT' ? 'text-[#EF4444]' : c.status === 'RESOLVED' ? 'text-[#22C55E]' : 'text-[#06B6D4]'
                    }`}>
                      {c.status.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      <div>{OUTCOME_LABELS[c.outcome]}</div>
                      {c.escalationReason && (
                        <div className="text-[11px] text-amber-300/80">{c.escalationReason}</div>
                      )}
                      {c.lastAiDecision && !c.escalationReason && (
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {Math.round(c.lastAiDecision.confidence * 100)}% confidence
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      ₹{c.totalCostInr.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onNavigate('chat', c.awb)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:border-[#8B5CF6] hover:text-white cursor-pointer"
                        >
                          <MessageSquare className="h-3 w-3" /> Open
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggle(c)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-800 cursor-pointer"
                        >
                          {c.aiPaused ? <RotateCcw className="h-3 w-3 text-[#22C55E]" /> : <UserCheck className="h-3 w-3 text-[#F59E0B]" />}
                          {c.aiPaused ? 'Resume AI' : 'Take Over'}
                        </button>
                      </div>
                    </td>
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
