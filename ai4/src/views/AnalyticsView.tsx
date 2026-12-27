import { useMemo } from 'react';
import { AnalyticsChart } from '../components/charts/AnalyticsChart';
import { LANGUAGE_LABELS, REASON_LABELS } from '../lib/ndrRules';
import type { AnalyticsPayload, DashboardMetrics } from '../types/ndr';

interface AnalyticsViewProps {
  analytics: AnalyticsPayload | null;
  metrics: DashboardMetrics | null;
}

export function AnalyticsView({ analytics, metrics }: AnalyticsViewProps) {
  const reattemptConfig = useMemo(() => ({
    type: 'bar' as const,
    data: {
      labels: analytics?.reattemptSuccessRate.map((x) => x.attempt) ?? [],
      datasets: [
        {
          label: 'Rescue Rate %',
          data: analytics?.reattemptSuccessRate.map((x) => x.rate) ?? [],
          backgroundColor: ['#06B6D4', '#8B5CF6', '#22C55E'],
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#CBD5E1' }, grid: { display: false } },
        y: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(148,163,184,0.08)' }, max: 100 },
      },
    },
  }), [analytics]);

  const costConfig = useMemo(() => ({
    type: 'bar' as const,
    data: {
      labels: analytics?.aiCostBreakdown.map((x) => x.category) ?? [],
      datasets: [
        {
          label: 'Total AI Cost (₹)',
          data: analytics?.aiCostBreakdown.map((x) => x.costInr) ?? [],
          backgroundColor: 'rgba(139, 92, 246, 0.82)',
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#94A3B8', font: { size: 10 } }, grid: { display: false } },
        y: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(148,163,184,0.08)' } },
      },
    },
  }), [analytics]);

  const rescuedVsRtoConfig = useMemo(() => ({
    type: 'bar' as const,
    data: {
      labels: analytics?.reasonDistribution.map((r) => REASON_LABELS[r.reason]) ?? [],
      datasets: [
        {
          label: 'Total Cases',
          data: analytics?.reasonDistribution.map((r) => r.count) ?? [],
          backgroundColor: 'rgba(100, 116, 139, 0.55)',
          borderRadius: 4,
        },
        {
          label: 'Rescued',
          data: analytics?.reasonDistribution.map((r) => r.rescued) ?? [],
          backgroundColor: 'rgba(34, 197, 94, 0.85)',
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#CBD5E1', boxWidth: 10 } } },
      scales: {
        x: { ticks: { color: '#94A3B8', font: { size: 10 } }, grid: { display: false } },
        y: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(148,163,184,0.08)' } },
      },
    },
  }), [analytics]);

  const langConfig = useMemo(() => ({
    type: 'doughnut' as const,
    data: {
      labels: analytics?.languageDistribution.map((l) => LANGUAGE_LABELS[l.language]) ?? [],
      datasets: [
        {
          data: analytics?.languageDistribution.map((l) => l.count) ?? [],
          backgroundColor: ['#06B6D4', '#8B5CF6', '#22C55E', '#F59E0B'],
          borderColor: '#101827',
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '58%',
      plugins: { legend: { position: 'right' as const, labels: { color: '#CBD5E1', boxWidth: 10 } } },
    },
  }), [analytics]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-white">Analytics & Executive Reports</h2>
        <p className="text-xs text-slate-400">Performance tracked against India AI Open pilot targets</p>
      </div>

      {/* Pilot Goals Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card p-4">
          <p className="text-xs text-slate-400">Rescue Percentage</p>
          <p className="mt-1 font-display text-2xl font-semibold text-[#22C55E] tabular-nums">{metrics?.rescuePercentage ?? 0}%</p>
          <p className="text-[11px] text-slate-500">Goal: &gt;70% re-attempt success</p>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs text-slate-400">Median Resolution</p>
          <p className="mt-1 font-display text-2xl font-semibold text-white tabular-nums">{metrics?.avgResolutionMinutes ?? 0} min</p>
          <p className="text-[11px] text-slate-500">Goal: under 120 minutes</p>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs text-slate-400">AI Cost / Rescued</p>
          <p className="mt-1 font-display text-2xl font-semibold text-[#06B6D4] tabular-nums">₹{(metrics?.aiCostPerRescueInr ?? 0).toFixed(2)}</p>
          <p className="text-[11px] text-slate-500">Goal: below ₹10.00</p>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs text-slate-400">Estimated RTO Savings</p>
          <p className="mt-1 font-display text-2xl font-semibold text-[#8B5CF6] tabular-nums">₹{(metrics?.estimatedRtoSavingsInr ?? 0).toLocaleString('en-IN')}</p>
          <p className="text-[11px] text-slate-500">Target RTO rate: below 24%</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="surface-card p-5">
          <h3 className="font-display text-sm font-semibold text-white mb-4">Re-attempt Success Rate by Attempt #</h3>
          <AnalyticsChart config={reattemptConfig} height={250} ariaLabel="Re-attempt success rate chart" />
        </div>
        <div className="surface-card p-5">
          <h3 className="font-display text-sm font-semibold text-white mb-4">Total Cases vs Rescued by Reason</h3>
          <AnalyticsChart config={rescuedVsRtoConfig} height={250} ariaLabel="Rescued versus total cases chart" />
        </div>
        <div className="surface-card p-5">
          <h3 className="font-display text-sm font-semibold text-white mb-4">AI Cost Breakdown by NDR Category (₹)</h3>
          <AnalyticsChart config={costConfig} height={250} ariaLabel="AI cost analytics bar chart" />
        </div>
        <div className="surface-card p-5">
          <h3 className="font-display text-sm font-semibold text-white mb-4">Multilingual Engagement Mix</h3>
          <AnalyticsChart config={langConfig} height={250} ariaLabel="Multilingual engagement chart" />
        </div>
      </div>
    </div>
  );
}
