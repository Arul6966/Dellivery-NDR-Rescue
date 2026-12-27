import { useEffect, useState } from 'react';
import { api } from '../services/api';
import { OUTCOME_LABELS, REASON_LABELS } from '../lib/ndrRules';
import type { ShipmentRecord, TimelineEvent } from '../types/ndr';
import { TrackingRouteScene } from '../components/three/TrackingRouteScene';

interface TrackingViewProps {
  initialAwb?: string | null;
}

export function TrackingView({ initialAwb }: TrackingViewProps) {
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [selectedAwb, setSelectedAwb] = useState<string>('');
  const [events, setEvents] = useState<TimelineEvent[]>([]);

  useEffect(() => {
    api.getShipments({ perPage: 30 }).then((res) => {
      setShipments(res.data);
      const target = initialAwb && res.data.some((s) => s.awb === initialAwb)
        ? initialAwb
        : initialAwb || res.data[0]?.awb || '';
      setSelectedAwb(target);
    }).catch(() => {});
  }, [initialAwb]);

  useEffect(() => {
    if (!selectedAwb) return;
    api.getShipmentTimeline(selectedAwb).then((res) => setEvents(res.events)).catch(() => {});
  }, [selectedAwb]);

  const active = shipments.find((s) => s.awb === selectedAwb);
  const progress = !active
    ? 0.25
    : active.shipmentStatus === 'DELIVERED'
    ? 0.96
    : active.shipmentStatus === 'REATTEMPT_SCHEDULED'
    ? 0.72
    : active.shipmentStatus === 'ADDRESS_UPDATED'
    ? 0.64
    : active.shipmentStatus === 'PREPAID_LINK_SENT'
    ? 0.56
    : active.shipmentStatus === 'RTO_CONFIRMED'
    ? 0.14
    : 0.42;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">3D Shipment Tracking & Timeline</h2>
          <p className="text-xs text-slate-400">Live recovery route visualization with milestone progression</p>
        </div>
        <select
          aria-label="Select shipment AWB to track"
          value={selectedAwb}
          onChange={(e) => setSelectedAwb(e.target.value)}
          className="rounded-lg border border-slate-700 bg-[#101827] px-3 py-2 text-xs font-mono text-white"
        >
          {shipments.map((s) => (
            <option key={s.awb} value={s.awb}>
              {s.awb} · {s.city} ({s.shipmentStatus})
            </option>
          ))}
        </select>
      </div>

      <TrackingRouteScene
        progress={progress}
        cityLabel={active ? `${active.city} (${active.pincode})` : 'Destination Hub'}
        statusLabel={active ? active.shipmentStatus.replace(/_/g, ' ') : 'Loading'}
      />

      {active && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 surface-card p-5 space-y-3 text-xs">
            <h3 className="font-display text-base font-semibold text-white">Shipment Summary</h3>
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="flex justify-between"><span className="text-slate-400">AWB</span><span className="font-mono text-white">{active.awb}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Brand</span><span className="text-slate-200">{active.brand}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Reason</span><span className="text-slate-200">{REASON_LABELS[active.reasonCode]}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Payment</span><span className="font-mono text-slate-200">{active.paymentMode}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Attempt</span><span className="font-mono text-slate-200">{active.attemptNo}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Resolution</span><span className="text-[#22C55E]">{active.aiResolution ? OUTCOME_LABELS[active.aiResolution] : 'Pending'}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Next Slot</span><span className="font-mono text-cyan-300">{active.nextAttemptDate ? `${active.nextAttemptDate} (${active.nextAttemptSlot})` : 'Not scheduled'}</span></div>
            </div>
          </div>

          <div className="lg:col-span-8 surface-card p-5">
            <h3 className="font-display text-base font-semibold text-white mb-4">Audit Timeline</h3>
            {events.length === 0 ? (
              <p className="text-xs text-slate-400">No timeline entries for this shipment yet.</p>
            ) : (
              <ol className="divide-y divide-slate-800/80">
                {events.map((ev) => (
                  <li key={ev.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-medium text-slate-100">{ev.title}</p>
                      <p className="text-xs text-slate-400">{ev.actor} · {ev.detail}</p>
                    </div>
                    <time className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(ev.timestamp).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
