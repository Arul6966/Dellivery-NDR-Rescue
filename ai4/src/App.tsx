import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Building2,
  FlaskConical,
  LayoutDashboard,
  MapPin,
  Menu,
  MessageSquare,
  Package,
  PlugZap,
  Settings,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from './services/api';
import type { AnalyticsPayload, AppRoute, DashboardMetrics, TimelineEvent } from './types/ndr';
import { DashboardView } from './views/DashboardView';
import { ShipmentsView } from './views/ShipmentsView';
import { ChatSimulatorView } from './views/ChatSimulatorView';
import { ConversationsAndTakeoverView } from './views/ConversationsAndTakeoverView';
import { TrackingView } from './views/TrackingView';
import { TmsIntegrationView } from './views/TmsIntegrationView';
import { AnalyticsView } from './views/AnalyticsView';
import { BrandsView } from './views/BrandsView';
import { EvaluationView } from './views/EvaluationView';
import { SettingsView } from './views/SettingsView';

const NAV_ITEMS: Array<{ id: AppRoute; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'shipments', label: 'NDR Shipments', icon: Package },
  { id: 'conversations', label: 'AI Conversations', icon: Bot },
  { id: 'chat', label: 'Chat Simulator', icon: MessageSquare },
  { id: 'tracking', label: '3D Tracking', icon: MapPin },
  { id: 'tms', label: 'TMS Integration', icon: PlugZap },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'takeover', label: 'Human Takeover', icon: UserCheck },
  { id: 'brands', label: 'Brand Config', icon: Building2 },
  { id: 'evaluation', label: 'AI Evaluation', icon: FlaskConical },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [selectedAwb, setSelectedAwb] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [activity, setActivity] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' | 'info' } | null>(null);

  const showToast = useCallback((msg: string, tone: 'success' | 'error' | 'info' = 'info') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3600);
  }, []);

  const refreshDashboard = useCallback(async () => {
    try {
      const [m, a, act] = await Promise.all([
        api.getDashboardMetrics(),
        api.getAnalytics(),
        api.getActivityFeed(14),
      ]);
      setMetrics(m);
      setAnalytics(a);
      setActivity(act.items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to reach backend API', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    refreshDashboard();
  }, [refreshDashboard]);

  const handleNavigate = useCallback((next: AppRoute, awb?: string) => {
    setRoute(next);
    if (awb) setSelectedAwb(awb);
    else if (next !== 'chat' && next !== 'tracking') setSelectedAwb(null);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const handleSyncTms = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await api.syncTmsNdr(1);
      showToast(`Synced ${res.syncedCount} real NDR records from Dellivery TMS`, 'success');
      await refreshDashboard();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'TMS sync failed', 'error');
    } finally {
      setSyncing(false);
    }
  }, [refreshDashboard, showToast]);

  const activeNav = NAV_ITEMS.find((n) => n.id === route) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#080B14] text-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[244px] lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-800/80 bg-[#0B101D]">
        <div className="flex h-16 items-center px-5 border-b border-slate-800/80">
          <a
            href="#dashboard"
            onClick={(e) => { e.preventDefault(); handleNavigate('dashboard'); }}
            className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Dellivery NDR Rescue
          </a>
        </div>
        <nav aria-label="Main modules" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#8B5CF6]/18 text-white'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#8B5CF6]' : 'text-slate-500'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="border-t border-slate-800/80 px-5 py-4 text-[11px] text-slate-500">
          <p className="font-medium text-slate-400">India AI Open Pilot</p>
          <p className="mt-0.5 tabular-nums">Target: RTO &lt; 24% · Cost &lt; ₹10</p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-[260px] bg-[#0B101D] border-r border-slate-800 flex flex-col">
            <div className="flex h-16 items-center justify-between px-4 border-b border-slate-800">
              <span className="font-display text-sm font-bold text-white">Dellivery NDR Rescue</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation menu" className="p-1.5 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav aria-label="Mobile modules" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-[#8B5CF6]/20 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-[244px] flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-800/80 bg-[#080B14]/95 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg border border-slate-700 p-2 text-slate-300 hover:text-white"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
              <Activity className="h-3.5 w-3.5 text-[#06B6D4] hidden sm:inline shrink-0" />
              <span className="truncate font-medium text-white">{activeNav.label}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleNavigate('chat')}
            className="rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Test AI Agent
          </button>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          {route === 'dashboard' && (
            <DashboardView
              metrics={metrics}
              analytics={analytics}
              activity={activity}
              loading={loading}
              syncing={syncing}
              onSyncTms={handleSyncTms}
              onNavigate={handleNavigate}
            />
          )}
          {route === 'shipments' && (
            <ShipmentsView onNavigate={handleNavigate} onSyncTms={handleSyncTms} syncing={syncing} onToast={showToast} />
          )}
          {route === 'conversations' && (
            <ConversationsAndTakeoverView mode="all" onNavigate={handleNavigate} onToast={showToast} />
          )}
          {route === 'takeover' && (
            <ConversationsAndTakeoverView mode="takeover" onNavigate={handleNavigate} onToast={showToast} />
          )}
          {route === 'chat' && (
            <ChatSimulatorView initialAwb={selectedAwb} onToast={showToast} />
          )}
          {route === 'tracking' && (
            <TrackingView initialAwb={selectedAwb} />
          )}
          {route === 'tms' && (
            <TmsIntegrationView onToast={showToast} onDataChanged={refreshDashboard} />
          )}
          {route === 'analytics' && (
            <AnalyticsView analytics={analytics} metrics={metrics} />
          )}
          {route === 'brands' && (
            <BrandsView onToast={showToast} />
          )}
          {route === 'evaluation' && (
            <EvaluationView onToast={showToast} />
          )}
          {route === 'settings' && <SettingsView />}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 rounded-lg border px-4 py-3 text-xs font-medium shadow-xl ${
            toast.tone === 'success'
              ? 'border-[#22C55E]/50 bg-[#0D1E17] text-emerald-200'
              : toast.tone === 'error'
              ? 'border-[#EF4444]/50 bg-[#231014] text-rose-200'
              : 'border-slate-700 bg-[#101827] text-slate-100'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
