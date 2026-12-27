import { useCallback, useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { api } from '../services/api';
import { LANGUAGE_LABELS } from '../lib/ndrRules';
import type { BrandConfig, SupportedLanguage } from '../types/ndr';

interface BrandsViewProps {
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const ALL_ACTIONS = [
  'REATTEMPT_SCHEDULED',
  'ADDRESS_UPDATED',
  'SWITCH_TO_PREPAID',
  'RTO_CONFIRMED',
] as const;

export function BrandsView({ onToast }: BrandsViewProps) {
  const [brands, setBrands] = useState<BrandConfig[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.getBrands();
      setBrands(res.data);
    } catch {
      onToast('Failed to load brand configurations', 'error');
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const updateLocal = (id: string, patch: Partial<BrandConfig>) => {
    setBrands((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const toggleAction = (b: BrandConfig, action: (typeof ALL_ACTIONS)[number]) => {
    const exists = b.allowedActions.includes(action);
    const next = exists ? b.allowedActions.filter((a) => a !== action) : [...b.allowedActions, action];
    if (next.length === 0) return;
    updateLocal(b.id, { allowedActions: next });
  };

  const toggleLang = (b: BrandConfig, lang: SupportedLanguage) => {
    const exists = b.supportedLanguages.includes(lang);
    const next = exists ? b.supportedLanguages.filter((l) => l !== lang) : [...b.supportedLanguages, lang];
    if (next.length === 0) return;
    updateLocal(b.id, { supportedLanguages: next });
  };

  const saveBrand = async (b: BrandConfig) => {
    setSavingId(b.id);
    try {
      await api.saveBrand(b);
      onToast(`Saved ${b.name} recovery policy`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-white">Brand Configuration & Guardrails</h2>
        <p className="text-xs text-slate-400">Enforced server-side before every AI reply and TMS write-back</p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {brands.map((b) => (
          <div key={b.id} className="surface-card p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="font-display text-base font-semibold text-white">{b.name}</h3>
                <p className="text-[11px] text-slate-500">Updated {new Date(b.updatedAt).toLocaleDateString('en-IN')}</p>
              </div>
              <button
                type="button"
                disabled={savingId === b.id}
                onClick={() => saveBrand(b)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                {savingId === b.id ? 'Saving...' : 'Save Policy'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 block">
                <span className="text-slate-400">Communication Tone</span>
                <select
                  value={b.tone}
                  onChange={(e) => updateLocal(b.id, { tone: e.target.value as BrandConfig['tone'] })}
                  className="w-full rounded-lg border border-slate-700 bg-[#080B14] px-2.5 py-2 text-white"
                >
                  <option value="friendly">Friendly</option>
                  <option value="empathetic">Empathetic</option>
                  <option value="formal">Formal</option>
                  <option value="concise">Concise</option>
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="text-slate-400">Escalate After Attempts</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={b.escalateAfterAttempts}
                  onChange={(e) => updateLocal(b.id, { escalateAfterAttempts: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-700 bg-[#080B14] px-2.5 py-2 font-mono text-white"
                />
              </label>
            </div>

            <div className="space-y-2 text-xs">
              <p className="text-slate-400">Supported Languages</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(LANGUAGE_LABELS) as SupportedLanguage[]).map((lang) => {
                  const active = b.supportedLanguages.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => toggleLang(b, lang)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] cursor-pointer ${
                        active ? 'border-[#06B6D4] bg-[#06B6D4]/15 text-cyan-200' : 'border-slate-700 text-slate-400'
                      }`}
                    >
                      {LANGUAGE_LABELS[lang]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <p className="text-slate-400">Allowed Automated TMS Actions</p>
              <div className="flex flex-wrap gap-2">
                {ALL_ACTIONS.map((act) => {
                  const active = b.allowedActions.includes(act);
                  return (
                    <button
                      key={act}
                      type="button"
                      onClick={() => toggleAction(b, act)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] cursor-pointer ${
                        active ? 'border-[#22C55E]/70 bg-[#22C55E]/15 text-emerald-200' : 'border-slate-700 text-slate-400'
                      }`}
                    >
                      {act.replace(/_/g, ' ')}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
