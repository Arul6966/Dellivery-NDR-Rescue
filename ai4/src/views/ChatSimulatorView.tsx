import { useCallback, useEffect, useRef, useState } from 'react';
import { Send, UserCheck, RotateCcw, CheckCheck } from 'lucide-react';
import { api } from '../services/api';
import { LANGUAGE_LABELS, OUTCOME_LABELS, REASON_LABELS } from '../lib/ndrRules';
import type { ChatMessage, ConversationRecord, ShipmentRecord, SupportedLanguage } from '../types/ndr';
import { AiNeuralScene } from '../components/three/AiNeuralScene';

interface ChatSimulatorViewProps {
  initialAwb?: string | null;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const QUICK_PROMPTS: Array<{ lang: SupportedLanguage; label: string; text: string }> = [
  { lang: 'en', label: 'English', text: 'Please deliver tomorrow morning, I will be available.' },
  { lang: 'hi', label: 'Hindi', text: 'कल दोपहर डिलीवरी कर दीजिए, मैं घर पर रहूँगा।' },
  { lang: 'hinglish', label: 'Hinglish', text: 'Cash ready nahi hai bhai, prepaid link bhej do.' },
  { lang: 'ta', label: 'Tamil', text: 'நாளை மாலை டெலிவரி செய்யுங்கள்.' },
  { lang: 'en', label: 'Address Fix', text: 'House 42B, Anna Salai, Near LIC Tower, Chennai, 600002' },
  { lang: 'en', label: 'STOP Opt-out', text: 'STOP' },
];

export function ChatSimulatorView({ initialAwb, onToast }: ChatSimulatorViewProps) {
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeConv, setActiveConv] = useState<ConversationRecord | null>(null);
  const [shipment, setShipment] = useState<ShipmentRecord | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [senderRole, setSenderRole] = useState<'CUSTOMER' | 'OPERATOR'>('CUSTOMER');
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadList = useCallback(async () => {
    try {
      const res = await api.getConversations();
      setConversations(res.data);
      return res.data;
    } catch {
      return [];
    }
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setSelectedId(id);
    try {
      const res = await api.getConversation(id);
      setActiveConv(res.conversation);
      setMessages(res.messages);
      setShipment(res.shipment);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to open conversation', 'error');
    }
  }, [onToast]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (initialAwb) {
        try {
          const started = await api.startConversation(initialAwb);
          if (!mounted) return;
          await loadList();
          await openConversation(started.conversation.id);
          return;
        } catch (err) {
          onToast(err instanceof Error ? err.message : 'Could not open shipment chat', 'error');
        }
      }
      const list = await loadList();
      if (mounted && list.length > 0) {
        openConversation(list[0].id);
      }
    })();
    return () => { mounted = false; };
  }, [initialAwb, loadList, openConversation, onToast]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const sendText = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || !selectedId) return;
    setSending(true);
    setDraft('');
    try {
      const res = await api.sendMessage(selectedId, clean, senderRole);
      setActiveConv(res.conversation);
      setShipment(res.shipment);
      setMessages((prev) => [...prev, ...res.addedMessages]);
      loadList();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Message send failed', 'error');
    } finally {
      setSending(false);
    }
  };

  const toggleTakeover = async () => {
    if (!activeConv) return;
    try {
      if (activeConv.aiPaused) {
        const res = await api.resumeConversation(activeConv.id);
        setActiveConv(res.conversation);
        setSenderRole('CUSTOMER');
        onToast('AI agent resumed for this conversation', 'success');
      } else {
        const res = await api.takeoverConversation(activeConv.id);
        setActiveConv(res.conversation);
        setSenderRole('OPERATOR');
        onToast('Human takeover enabled; AI paused', 'info');
      }
      openConversation(activeConv.id);
      loadList();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Takeover action failed', 'error');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 min-h-[680px]">
      {/* Left Conversation List */}
      <aside className="lg:col-span-3 surface-card flex flex-col max-h-[720px] overflow-hidden">
        <div className="border-b border-slate-800 px-4 py-3.5">
          <h2 className="font-display text-sm font-semibold text-white">Active Threads</h2>
          <p className="text-xs text-slate-400 tabular-nums">{conversations.length} conversations</p>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
          {conversations.slice(0, 30).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => openConversation(c.id)}
              className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                selectedId === c.id ? 'bg-[#8B5CF6]/15' : 'hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-white">{c.customerName}</span>
                <span className="font-mono text-[10px] text-slate-400 shrink-0">{c.language.toUpperCase()}</span>
              </div>
              <p className="mt-0.5 truncate text-[11px] font-mono text-slate-400">{c.awb} · {c.brand}</p>
              <p className={`mt-1 text-[11px] ${
                c.status === 'HUMAN_TAKEOVER' ? 'text-[#F59E0B]' : c.status === 'OPTED_OUT' ? 'text-[#EF4444]' : c.status === 'RESOLVED' ? 'text-[#22C55E]' : 'text-[#06B6D4]'
              }`}>
                {OUTCOME_LABELS[c.outcome]}
              </p>
            </button>
          ))}
        </div>
      </aside>

      {/* Center WhatsApp-Style Chat Window */}
      <section className="lg:col-span-6 surface-card flex flex-col max-h-[720px] overflow-hidden">
        {activeConv && shipment ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#0D1424] px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-white">{activeConv.customerName}</h3>
                <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {shipment.awb} · {shipment.brand} · {LANGUAGE_LABELS[activeConv.language]}
                </p>
              </div>
              <button
                type="button"
                onClick={toggleTakeover}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  activeConv.aiPaused
                    ? 'border-[#22C55E]/50 text-[#22C55E] hover:bg-[#22C55E]/10'
                    : 'border-[#F59E0B]/50 text-[#F59E0B] hover:bg-[#F59E0B]/10'
                }`}
              >
                {activeConv.aiPaused ? <RotateCcw className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                {activeConv.aiPaused ? 'Resume AI' : 'Take Over'}
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto bg-[#080B14] p-4 space-y-3">
              {messages.map((m) => {
                const isCustomer = m.sender === 'CUSTOMER';
                const isSystem = m.sender === 'SYSTEM';
                if (isSystem) {
                  return (
                    <div key={m.id} className="text-center">
                      <span className="inline-block rounded-lg border border-slate-800 bg-[#101827] px-3 py-1 text-[11px] text-slate-400">
                        {m.text}
                      </span>
                    </div>
                  );
                }
                return (
                  <div key={m.id} className={`flex ${isCustomer ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        isCustomer
                          ? 'bg-[#8B5CF6] text-white'
                          : m.sender === 'OPERATOR'
                          ? 'bg-[#0E7490] text-white'
                          : 'border border-slate-800 bg-[#101827] text-slate-100'
                      }`}
                    >
                      <p className="mb-1 text-[10px] font-medium opacity-75">
                        {m.sender === 'AI' ? 'Gemini Rescue Agent' : m.sender === 'OPERATOR' ? 'Human Operator' : 'Customer'}
                        {m.tmsVerified ? ' · TMS Verified' : ''}
                      </p>
                      <p className="whitespace-pre-wrap">{m.text}</p>
                      <div className="mt-1.5 flex items-center justify-end gap-1.5 text-[10px] opacity-70 font-mono tabular-nums">
                        <span>{new Date(m.timestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
                        <CheckCheck className="h-3 w-3" />
                      </div>
                    </div>
                  </div>
                );
              })}
              {sending && (
                <div className="flex justify-start">
                  <div className="rounded-xl border border-slate-800 bg-[#101827] px-3.5 py-2 text-xs text-[#06B6D4]">
                    Processing message & verifying TMS state...
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {/* Quick Testing Buttons */}
            <div className="border-t border-slate-800 bg-[#0D1424] px-3 pt-2.5 pb-1 flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] text-slate-500 mr-1">Quick test:</span>
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  disabled={sending}
                  onClick={() => { setSenderRole('CUSTOMER'); sendText(qp.text); }}
                  className="rounded-md border border-slate-700/80 bg-[#080B14] px-2 py-1 text-[11px] text-slate-300 hover:border-[#06B6D4] hover:text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {qp.label}
                </button>
              ))}
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => { e.preventDefault(); sendText(draft); }}
              className="border-t border-slate-800/60 bg-[#0D1424] p-3 flex items-center gap-2"
            >
              <select
                aria-label="Message sender role"
                value={senderRole}
                onChange={(e) => setSenderRole(e.target.value as 'CUSTOMER' | 'OPERATOR')}
                className="rounded-lg border border-slate-700 bg-[#080B14] px-2.5 py-2 text-xs text-slate-200 shrink-0"
              >
                <option value="CUSTOMER">As Customer</option>
                <option value="OPERATOR">As Operator</option>
              </select>
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={senderRole === 'CUSTOMER' ? 'Simulate customer message (EN/HI/Hinglish/TA)...' : 'Send manual operator reply...'}
                className="flex-1 rounded-lg border border-slate-700 bg-[#080B14] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#8B5CF6]"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                className="inline-flex items-center justify-center rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-slate-400">
            Select a conversation to begin testing.
          </div>
        )}
      </section>

      {/* Right AI Inspector & 3D Neural Net */}
      <aside className="lg:col-span-3 surface-card p-4 space-y-4 max-h-[720px] overflow-y-auto">
        <div>
          <h3 className="font-display text-sm font-semibold text-white">AI Decision Inspector</h3>
          <p className="text-xs text-slate-400">Real-time neural classification & guardrails</p>
        </div>

        <AiNeuralScene active={sending} height={155} />

        {shipment && activeConv && (
          <div className="space-y-3 text-xs">
            <div className="border-t border-slate-800 pt-3 space-y-1.5">
              <p className="text-slate-400">Reason: <span className="text-slate-200">{REASON_LABELS[shipment.reasonCode]}</span></p>
              <p className="text-slate-400">Payment: <span className="font-mono text-slate-200">{shipment.paymentMode}{shipment.codAmount ? ` · ₹${shipment.codAmount}` : ''}</span></p>
              <p className="text-slate-400">Address: <span className="text-slate-300">{shipment.addressMasked}</span></p>
              <p className="text-slate-400">Phone: <span className="font-mono text-slate-300">{shipment.customerPhoneMasked}</span></p>
              <p className="text-slate-400">Source: <span className="text-[#06B6D4]">{shipment.source === 'TMS_LIVE' ? 'Live TMS Sandbox' : 'Local Seed'}</span></p>
            </div>

            {activeConv.lastAiDecision && (
              <div className="border-t border-slate-800 pt-3 space-y-1.5">
                <p className="font-medium text-white">Latest AI Classification</p>
                <p className="text-slate-400">Intent: <span className="text-[#22C55E]">{OUTCOME_LABELS[activeConv.outcome]}</span></p>
                <p className="text-slate-400 tabular-nums">Confidence: <span className="font-mono text-white">{Math.round(activeConv.lastAiDecision.confidence * 100)}%</span></p>
                <p className="text-slate-400 leading-relaxed">{activeConv.lastAiDecision.reasoning}</p>
              </div>
            )}

            <div className="border-t border-slate-800 pt-3 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
              <span>{activeConv.totalTokens} tokens</span>
              <span>₹{activeConv.totalCostInr.toFixed(2)} cost</span>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
