import { useCallback, useEffect, useState } from 'react';
import { Play, CheckCircle2, XCircle } from 'lucide-react';
import { api } from '../services/api';
import { OUTCOME_LABELS } from '../lib/ndrRules';
import type { EvaluationRunRecord } from '../types/ndr';
import { AiNeuralScene } from '../components/three/AiNeuralScene';

interface EvaluationViewProps {
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function EvaluationView({ onToast }: EvaluationViewProps) {
  const [runs, setRuns] = useState<EvaluationRunRecord[]>([]);
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getEvaluations();
      setRuns(res.data);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const execute = async (mode: 'RULE_BASELINE' | 'GEMINI_LIVE') => {
    setRunning(true);
    try {
      const run = await api.runEvaluation(mode, mode === 'GEMINI_LIVE' ? 10 : 300);
      setRuns((prev) => [run, ...prev]);
      onToast(`Completed ${run.totalSamples}-sample ${run.mode === 'GEMINI_LIVE' ? 'Gemini' : 'baseline'} evaluation`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Evaluation run failed', 'error');
    } finally {
      setRunning(false);
    }
  };

  const latest = runs[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">AI Evaluation Harness</h2>
          <p className="text-xs text-slate-400">Measures actual calculated accuracy against the 300-sample multilingual gold benchmark</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={running}
            onClick={() => execute('RULE_BASELINE')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running...' : 'Run 300-Sample Baseline'}
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => execute('GEMINI_LIVE')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#06B6D4]/70 px-4 py-2 text-xs font-medium text-cyan-200 hover:bg-[#06B6D4]/15 disabled:opacity-50 cursor-pointer"
          >
            Run Live Gemini Batch (10)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-4 surface-card p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-white">Neural Evaluation Monitor</h3>
          <AiNeuralScene active={running} height={190} />
          <p className="text-xs text-slate-400 leading-relaxed">
            No evaluation metrics are fabricated. Click either button above to execute the gold-outcome harness and compute outcome accuracy, language detection, address extraction, pincode checks, and INR cost per rescue.
          </p>
        </div>

        <div className="lg:col-span-8 surface-card p-5">
          {!latest ? (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center text-center">
              <p className="text-sm font-medium text-slate-200">No evaluation runs recorded yet</p>
              <p className="mt-1 text-xs text-slate-400 max-w-md">
                Launch the 300-sample baseline or live Gemini batch to calculate real performance metrics across English, Hindi, Hinglish, and Tamil utterances.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Latest Run · {latest.mode === 'GEMINI_LIVE' ? 'Live Gemini' : 'Rule Baseline'}
                  </h3>
                  <p className="text-xs text-slate-400">{latest.datasetNote}</p>
                </div>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {new Date(latest.runAt).toLocaleString('en-IN')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: 'Outcome Accuracy', val: `${latest.outcomeAccuracy}%`, tone: 'text-[#22C55E]' },
                  { label: 'Action Accuracy', val: `${latest.actionClassificationAccuracy}%`, tone: 'text-white' },
                  { label: 'Language Detection', val: `${latest.languageDetectionAccuracy}%`, tone: 'text-[#06B6D4]' },
                  { label: 'Address Extraction', val: `${latest.addressExtractionAccuracy}%`, tone: 'text-white' },
                  { label: 'Pincode Validation', val: `${latest.pincodeValidationRate}%`, tone: 'text-white' },
                  { label: 'Re-attempt Accuracy', val: `${latest.reattemptSchedulingAccuracy}%`, tone: 'text-white' },
                  { label: 'Incorrect Action Rate', val: `${latest.incorrectActionRate}%`, tone: latest.incorrectActionRate > 15 ? 'text-[#EF4444]' : 'text-[#22C55E]' },
                  { label: 'Cost / Rescue', val: `₹${latest.avgCostPerRescueInr.toFixed(2)}`, tone: 'text-[#8B5CF6]' },
                ].map((m) => (
                  <div key={m.label} className="rounded-lg border border-slate-800 bg-[#080B14] p-3">
                    <p className="text-[11px] text-slate-400">{m.label}</p>
                    <p className={`mt-1 font-mono text-lg font-semibold tabular-nums ${m.tone}`}>{m.val}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {latest && (
        <div className="surface-card overflow-hidden">
          <div className="border-b border-slate-800 px-5 py-3.5">
            <h3 className="font-display text-sm font-semibold text-white">Sample-Level Results (first {latest.results.length})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-[#0C1220] text-slate-400">
                  <th className="px-4 py-2.5 font-medium">Sample</th>
                  <th className="px-4 py-2.5 font-medium">Lang</th>
                  <th className="px-4 py-2.5 font-medium">Utterance</th>
                  <th className="px-4 py-2.5 font-medium">Gold Outcome</th>
                  <th className="px-4 py-2.5 font-medium">Predicted</th>
                  <th className="px-4 py-2.5 font-medium">Match</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {latest.results.slice(0, 25).map((r) => (
                  <tr key={r.sampleId} className="hover:bg-slate-800/35">
                    <td className="px-4 py-2 font-mono text-slate-300 whitespace-nowrap">{r.sampleId}</td>
                    <td className="px-4 py-2 font-mono text-slate-400">{r.language.toUpperCase()}→{r.detectedLanguage.toUpperCase()}</td>
                    <td className="px-4 py-2 text-slate-200 max-w-[280px] truncate">{r.customerUtterance}</td>
                    <td className="px-4 py-2 text-slate-400 whitespace-nowrap">{OUTCOME_LABELS[r.goldOutcome]}</td>
                    <td className="px-4 py-2 text-slate-200 whitespace-nowrap">{OUTCOME_LABELS[r.predictedOutcome]}</td>
                    <td className="px-4 py-2">
                      {r.actionCorrect ? <CheckCircle2 className="h-4 w-4 text-[#22C55E]" /> : <XCircle className="h-4 w-4 text-[#EF4444]" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
