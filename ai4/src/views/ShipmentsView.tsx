import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin, MessageSquare, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../services/api';
import { LANGUAGE_LABELS, OUTCOME_LABELS, REASON_LABELS } from '../lib/ndrRules';
import type { AppRoute, ShipmentRecord, TimelineEvent } from '../types/ndr';

interface ShipmentsViewProps {
  onNavigate: (route: AppRoute, awb?: string) => void;
  onSyncTms: () => Promise<void>;
  syncing: boolean;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function ShipmentsView({ onNavigate, onSyncTms, syncing, onToast }: ShipmentsViewProps) {
  const [rows, setRows] = useState<ShipmentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [reason, setReason] = useState('');
  const [brand, setBrand] = useState('');
  const [language, setLanguage] = useState('');
  const [shipmentStatus, setShipmentStatus] = useState('');
  const [conversationStatus, setConversationStatus] = useState('');
  const [paymentMode, setPaymentMode] = useState('');

  const [timelineAwb, setTimelineAwb] = useState<string | null>(null);
  const [timelineEvents, setTimelineEvents] = useState<TimelineEvent[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getShipments({
        search: search.trim() || undefined,
        reason: reason || undefined,
        brand: brand || undefined,
        language: language || undefined,
        shipmentStatus: shipmentStatus || undefined,
        conversationStatus: conversationStatus || undefined,
        paymentMode: paymentMode || undefined,
        page,
        perPage: 12,
      });
      setRows(res.data);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load shipments', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, reason, brand, language, shipmentStatus, conversationStatus, paymentMode, page, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const openTimeline = async (awb: string) => {
    setTimelineAwb(awb);
    setTimelineEvents([]);
    try {
      const res = await api.getShipmentTimeline(awb);
      setTimelineEvents(res.events);
    } catch {
      onToast('Could not load timeline events', 'error');
    }
  };

  const resetFilters = () => {
    setSearch('');
    setReason('');
    setBrand('');
    setLanguage('');
    setShipmentStatus('');
    setConversationStatus('');
    setPaymentMode('');
    setPage(1);
  };

  const statusTone = (status: ShipmentRecord['shipmentStatus']) => {
    if (status === 'REATTEMPT_SCHEDULED' || status === 'ADDRESS_UPDATED' || status === 'PREPAID_LINK_SENT' || status === 'DELIVERED') {
      return 'text-[#22C55E]';
    }
    if (status === 'RTO_CONFIRMED' || status === 'OPTED_OUT') return 'text-[#EF4444]';
    return 'text-[#F59E0B]';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">NDR Shipment Management</h2>
          <p className="text-xs text-slate-400 tabular-nums">
            Showing {rows.length} of {total} shipments · Phone numbers and street addresses are masked for privacy
          </p>
        </div>
        <button
          type="button"
          onClick={async () => { await onSyncTms(); load(); }}
          disabled={syncing}
          className="inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing...' : 'Sync TMS Page'}
        </button>
      </div>

      {/* Filters */}
      <div className="surface-card p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="relative flex items-center">
          <span className="sr-only">Search by AWB, NDR ID, or customer</span>
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search AWB or NDR ID..."
            className="w-full rounded-lg border border-slate-700/80 bg-[#080B14] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#8B5CF6]"
          />
        </label>

        <select
          aria-label="Filter by failure reason"
          value={reason}
          onChange={(e) => { setReason(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-700/80 bg-[#080B14] px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All failure reasons</option>
          {Object.entries(REASON_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>

        <select
          aria-label="Filter by brand"
          value={brand}
          onChange={(e) => { setBrand(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-700/80 bg-[#080B14] px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All brands</option>
          {['Wakefit', 'Plum', 'boAt', 'Mamaearth', 'Lenskart'].map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>

        <select
          aria-label="Filter by language"
          value={language}
          onChange={(e) => { setLanguage(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-700/80 bg-[#080B14] px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All languages</option>
          {Object.entries(LANGUAGE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>

        <select
          aria-label="Filter by shipment status"
          value={shipmentStatus}
          onChange={(e) => { setShipmentStatus(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-700/80 bg-[#080B14] px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All shipment statuses</option>
          <option value="NDR">Open NDR</option>
          <option value="REATTEMPT_SCHEDULED">Re-attempt Scheduled</option>
          <option value="ADDRESS_UPDATED">Address Updated</option>
          <option value="PREPAID_LINK_SENT">Prepaid Link Sent</option>
          <option value="RTO_CONFIRMED">RTO Confirmed</option>
          <option value="OPTED_OUT">Opted Out</option>
        </select>

        <select
          aria-label="Filter by conversation status"
          value={conversationStatus}
          onChange={(e) => { setConversationStatus(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-700/80 bg-[#080B14] px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All conversation statuses</option>
          <option value="AWAITING_CUSTOMER">Awaiting Customer</option>
          <option value="ACTIVE">Active</option>
          <option value="RESOLVED">Resolved</option>
          <option value="HUMAN_TAKEOVER">Human Takeover</option>
          <option value="OPTED_OUT">Opted Out</option>
        </select>

        <select
          aria-label="Filter by payment mode"
          value={paymentMode}
          onChange={(e) => { setPaymentMode(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-700/80 bg-[#080B14] px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All payment modes</option>
          <option value="COD">COD</option>
          <option value="PREPAID">Prepaid</option>
        </select>

        <button
          type="button"
          onClick={resetFilters}
          className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
        >
          Reset Filters
        </button>
      </div>

      {/* Table */}
      <div className="surface-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0C1220] text-slate-400">
                <th className="px-4 py-3 font-medium">AWB / NDR ID</th>
                <th className="px-4 py-3 font-medium">Brand</th>
                <th className="px-4 py-3 font-medium">Customer (Masked)</th>
                <th className="px-4 py-3 font-medium">Failure Reason</th>
                <th className="px-4 py-3 font-medium">Payment</th>
                <th className="px-4 py-3 font-medium text-right">Attempt</th>
                <th className="px-4 py-3 font-medium">Shipment Status</th>
                <th className="px-4 py-3 font-medium">AI Resolution</th>
                <th className="px-4 py-3 font-medium">Updated</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={10} className="px-4 py-3.5">
                      <div className="h-4 w-full rounded skeleton" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-sm text-slate-400">
                    No shipments match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((s) => (
                  <tr key={s.awb} className="transition-colors hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                      <div className="font-medium text-white">{s.awb}</div>
                      <div className="text-[11px] text-slate-500">
                        {s.ndrId} · {s.source === 'TMS_LIVE' ? 'Live TMS' : 'Seed'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-200 whitespace-nowrap">{s.brand}</td>
                    <td className="px-4 py-3">
                      <div className="text-slate-200">{s.customerName}</div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {s.customerPhoneMasked} · {s.city} ({s.pincode})
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                      {REASON_LABELS[s.reasonCode]}
                      <div className="text-[11px] text-slate-500">{LANGUAGE_LABELS[s.language]}</div>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap text-slate-300">
                      {s.paymentMode}
                      {s.paymentMode === 'COD' && s.codAmount > 0 ? ` · ₹${s.codAmount}` : ''}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">{s.attemptNo}</td>
                    <td className={`px-4 py-3 font-medium whitespace-nowrap ${statusTone(s.shipmentStatus)}`}>
                      {s.shipmentStatus.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                      {s.aiResolution ? OUTCOME_LABELS[s.aiResolution] : 'Pending'}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap">
                      {new Date(s.lastUpdated).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onNavigate('chat', s.awb)}
                          aria-label={`Open chat for ${s.awb}`}
                          className="rounded-md border border-slate-700 p-1.5 text-slate-300 hover:border-[#8B5CF6] hover:text-white cursor-pointer"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('tracking', s.awb)}
                          aria-label={`Track ${s.awb} in 3D`}
                          className="rounded-md border border-slate-700 p-1.5 text-slate-300 hover:border-[#06B6D4] hover:text-white cursor-pointer"
                        >
                          <MapPin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openTimeline(s.awb)}
                          className="rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800 cursor-pointer"
                        >
                          Timeline
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-slate-800 px-4 py-3 text-xs text-slate-400">
          <span className="tabular-nums">Page {page} of {totalPages}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="rounded-md border border-slate-700 p-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="rounded-md border border-slate-700 p-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Timeline Drawer Modal */}
      {timelineAwb && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={`Timeline for ${timelineAwb}`}>
          <div className="surface-card-solid w-full max-w-lg max-h-[82vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">Shipment Timeline</h3>
                <p className="text-xs font-mono text-[#06B6D4]">{timelineAwb}</p>
              </div>
              <button
                type="button"
                onClick={() => setTimelineAwb(null)}
                aria-label="Close timeline dialog"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-5 space-y-4">
              {timelineEvents.length === 0 ? (
                <p className="text-sm text-slate-400">Loading timeline events...</p>
              ) : (
                timelineEvents.map((ev) => (
                  <div key={ev.id} className="border-b border-slate-800/70 pb-3 last:border-b-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-white">{ev.title}</span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(ev.timestamp).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{ev.actor} · {ev.detail}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
