import { useMemo, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { RefreshCw, MessageSquare, ArrowRight } from 'lucide-react';
import type { AnalyticsPayload, AppRoute, DashboardMetrics, TimelineEvent } from '../types/ndr';
import { HeroCommandScene } from '../components/three/HeroCommandScene';
import { AnalyticsChart } from '../components/charts/AnalyticsChart';
import { LANGUAGE_LABELS, REASON_LABELS } from '../lib/ndrRules';

interface DashboardViewProps {
  metrics: DashboardMetrics | null;
  analytics: AnalyticsPayload | null;
  activity: TimelineEvent[];
  loading: boolean;
  syncing: boolean;
  onSyncTms: () => void;
  onNavigate: (route: AppRoute, awb?: string) => void;
}

export function DashboardView({
  metrics,
  analytics,
  activity,
  loading,
  syncing,
  onSyncTms,
  onNavigate,
}: DashboardViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (loading || !metrics || !containerRef.current) return;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const ctx = gsap.context(() => {
      const targets = containerRef.current?.querySelectorAll('[data-kpi-card]');
      if (!targets || targets.length === 0) return;
      gsap.from(targets, {
        y: 12,
        opacity: 0,
        duration: 0.42,
        stagger: 0.04,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      });
    }, containerRef);
    return () => ctx.revert();
  }, [loading, metrics]);

  const dailyChartConfig = useMemo(() => ({
    type: 'bar' as const,
    data: {
      labels: analytics?.dailyVolume.map((d) => d.date) ?? [],
      datasets: [
        {
          label: 'Total NDR',
          data: analytics?.dailyVolume.map((d) => d.ndr) ?? [],
          backgroundColor: 'rgba(139, 92, 246, 0.78)',
          borderRadius: 4,
        },
        {
          label: 'Rescued',
          data: analytics?.dailyVolume.map((d) => d.rescued) ?? [],
          backgroundColor: 'rgba(6, 182, 212, 0.85)',
          borderRadius: 4,
        },
        {
          label: 'RTO',
          data: analytics?.dailyVolume.map((d) => d.rto) ?? [],
          backgroundColor: 'rgba(239, 68, 68, 0.7)',
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#CBD5E1', boxWidth: 10 } } },
      scales: {
        x: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(148,163,184,0.08)' } },
      },
    },
  }), [analytics]);

  const reasonChartConfig = useMemo(() => ({
    type: 'doughnut' as const,
    data: {
      labels: analytics?.reasonDistribution.map((r) => REASON_LABELS[r.reason]) ?? [],
      datasets: [
        {
          data: analytics?.reasonDistribution.map((r) => r.count) ?? [],
          backgroundColor: ['#8B5CF6', '#06B6D4', '#F59E0B', '#EF4444', '#64748B'],
          borderColor: '#101827',
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '62%',
      plugins: {
        legend: { position: 'right' as const, labels: { color: '#CBD5E1', boxWidth: 10, font: { size: 11 } } },
      },
    },
  }), [analytics]);

  const languageChartConfig = useMemo(() => ({
    type: 'bar' as const,
    data: {
      labels: analytics?.languageDistribution.map((l) => LANGUAGE_LABELS[l.language]) ?? [],
      datasets: [
        {
          label: 'Conversations',
          data: analytics?.languageDistribution.map((l) => l.count) ?? [],
          backgroundColor: ['#06B6D4', '#8B5CF6', '#22C55E', '#F59E0B'],
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y: { ticks: { color: '#CBD5E1' }, grid: { display: false } },
      },
    },
  }), [analytics]);

  const rtoTrendConfig = useMemo(() => ({
    type: 'line' as const,
    data: {
      labels: analytics?.rtoTrend.map((d) => d.date) ?? [],
      datasets: [
        {
          label: 'Actual RTO %',
          data: analytics?.rtoTrend.map((d) => d.rate) ?? [],
          borderColor: '#06B6D4',
          backgroundColor: 'rgba(6, 182, 212, 0.12)',
          fill: true,
          tension: 0.35,
        },
        {
          label: 'Target (<24%)',
          data: analytics?.rtoTrend.map((d) => d.target) ?? [],
          borderColor: '#22C55E',
          borderDash: [5, 5],
          pointRadius: 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#CBD5E1', boxWidth: 10 } } },
      scales: {
        x: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(148,163,184,0.08)' } },
        y: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(148,163,184,0.08)' }, min: 0 },
      },
    },
  }), [analytics]);

  const kpiCards = metrics
    ? [
        { label: 'Total NDR Shipments', value: metrics.totalNdr.toLocaleString(), sub: `${metrics.tmsTotalAvailable.toLocaleString()} available in TMS` },
        { label: 'Rescue Rate', value: `${metrics.rescuePercentage}%`, sub: `${metrics.rescuedShipments} shipments rescued`, tone: 'text-[#22C55E]' },
        { label: 'Customers Contacted', value: metrics.customersContacted.toLocaleString(), sub: `${metrics.successfulConversations} resolved` },
        { label: 'Pending / Active', value: metrics.pendingConversations.toLocaleString(), sub: `${metrics.humanTakeoverCount} in human takeover`, tone: 'text-[#F59E0B]' },
        { label: 'RTO Confirmed', value: metrics.rtoConfirmed.toLocaleString(), sub: `${metrics.optedOutCount} opted out`, tone: 'text-[#EF4444]' },
        { label: 'Avg Resolution Time', value: `${metrics.avgResolutionMinutes} min`, sub: 'Target median under 120 min' },
        { label: 'Est. RTO Savings', value: `₹${metrics.estimatedRtoSavingsInr.toLocaleString('en-IN')}`, sub: '₹180 saved per rescued shipment', tone: 'text-[#06B6D4]' },
        { label: 'AI Cost / Rescue', value: `₹${metrics.aiCostPerRescueInr.toFixed(2)}`, sub: 'Target below ₹10.00' },
      ]
    : [];

  return (
    <div ref={containerRef} className="space-y-6">
      {/* 3D Hero Split */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-5 flex flex-col justify-between surface-card p-6">
          <div>
            <p className="text-xs font-medium text-[#06B6D4] mb-2">Operations Command Center</p>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-white [text-wrap:balance] leading-tight">
              AI delivery recovery across India’s last mile
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Monitor Non-Delivery Reports from the live Dellivery TMS sandbox, engage customers in English, Hindi, Hinglish, and Tamil, and execute idempotent reschedules with verified state checks.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onSyncTms}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#7C3AED] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing TMS...' : 'Sync 50 NDRs from TMS'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Open Chat Simulator
            </button>
          </div>
        </div>
        <div className="lg:col-span-7 min-h-[300px]">
          <HeroCommandScene rescuedCount={metrics?.rescuedShipments ?? 0} className="h-full min-h-[300px]" />
        </div>
      </section>

      {/* KPI Strip */}
      <section aria-label="Key recovery metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {loading || !metrics
          ? Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="surface-card p-5 space-y-2.5">
                <div className="h-3 w-28 rounded skeleton" />
                <div className="h-7 w-24 rounded skeleton" />
                <div className="h-3 w-36 rounded skeleton" />
              </div>
            ))
          : kpiCards.map((k) => (
              <div key={k.label} data-kpi-card className="surface-card surface-hover p-5">
                <p className="text-xs text-slate-400">{k.label}</p>
                <p className={`mt-2 font-display text-2xl font-semibold tabular-nums ${k.tone || 'text-white'}`}>
                  {k.value}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums">{k.sub}</p>
              </div>
            ))}
      </section>

      {/* Interactive Analytics Charts */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 surface-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Daily NDR Volume & Rescue Outcomes</h3>
              <p className="text-xs text-slate-400">Aggregated live from backend shipment records</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#06B6D4] hover:text-cyan-300 cursor-pointer whitespace-nowrap"
            >
              Full reports <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <AnalyticsChart config={dailyChartConfig} height={240} ariaLabel="Daily NDR volume and rescue outcomes bar chart" />
        </div>

        <div className="lg:col-span-5 surface-card p-5">
          <div className="mb-4">
            <h3 className="font-display text-base font-semibold text-white">NDR Reason Distribution</h3>
            <p className="text-xs text-slate-400">Failure breakdown across all 5 reason codes</p>
          </div>
          <AnalyticsChart config={reasonChartConfig} height={240} ariaLabel="NDR reason distribution doughnut chart" />
        </div>

        <div className="lg:col-span-5 surface-card p-5">
          <div className="mb-4">
            <h3 className="font-display text-base font-semibold text-white">Customer Language Distribution</h3>
            <p className="text-xs text-slate-400">English · Hindi · Hinglish · Tamil</p>
          </div>
          <AnalyticsChart config={languageChartConfig} height={220} ariaLabel="Language distribution bar chart" />
        </div>

        <div className="lg:col-span-7 surface-card p-5">
          <div className="mb-4">
            <h3 className="font-display text-base font-semibold text-white">RTO Rate Trend vs Client Goal</h3>
            <p className="text-xs text-slate-400">Benchmark target: reduce RTO below 24%</p>
          </div>
          <AnalyticsChart config={rtoTrendConfig} height={220} ariaLabel="RTO rate trend line chart" />
        </div>
      </section>

      {/* Live Activity Feed */}
      <section className="surface-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-white">Recent Shipment Activity</h3>
            <p className="text-xs text-slate-400">Chronological events recorded across AI conversations and TMS verifications</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('shipments')}
            className="text-xs font-medium text-[#8B5CF6] hover:text-violet-300 cursor-pointer whitespace-nowrap"
          >
            View all shipments
          </button>
        </div>
        {activity.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">No shipment events recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {activity.slice(0, 8).map((ev) => (
              <div key={ev.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onNavigate('tracking', ev.awb)}
                    className="text-sm font-medium text-slate-200 hover:text-[#06B6D4] cursor-pointer text-left"
                  >
                    {ev.title}
                  </button>
                  <p className="text-xs text-slate-400 truncate">
                    <span className="font-mono text-slate-300">{ev.awb}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{ev.actor}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{ev.detail}</span>
                  </p>
                </div>
                <time className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
                  {new Date(ev.timestamp).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                </time>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
