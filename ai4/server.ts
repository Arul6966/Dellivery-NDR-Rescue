import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { store } from './server/store';
import { tmsClient } from './server/tmsClient';
import { getGeminiModelName, isGeminiConfigured } from './server/geminiAgent';
import { processCustomerMessage, startConversationForAwb } from './server/conversationEngine';
import { runEvaluationHarness } from './server/evalHarness';
import type { BrandConfig, NdrReason, SupportedLanguage } from './src/types/ndr';

const PORT = Number(process.env.PORT || 3000);
const isEvalEnabled = () => (process.env.ENABLE_EVAL_ENDPOINTS ?? 'true').toLowerCase() !== 'false';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Baseline security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Helper for async route errors
const wrap = (fn: (req: Request, res: Response) => Promise<unknown> | unknown) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };

// ---------------- DASHBOARD & ANALYTICS ----------------
app.get('/api/dashboard/metrics', wrap((_req, res) => {
  res.json(store.computeDashboardMetrics());
}));

app.get('/api/dashboard/activity', wrap((_req, res) => {
  const limit = Math.min(40, Math.max(5, Number(_req.query.limit || 16)));
  const items = [...store.db.shipment_timelines]
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .slice(0, limit);
  res.json({ items });
}));

app.get('/api/analytics', wrap((_req, res) => {
  res.json(store.computeAnalytics());
}));

// ---------------- SHIPMENTS ----------------
app.get('/api/shipments', wrap((req, res) => {
  const search = String(req.query.search || '').trim().toUpperCase();
  const reason = String(req.query.reason || '').trim();
  const brand = String(req.query.brand || '').trim();
  const language = String(req.query.language || '').trim();
  const shipmentStatus = String(req.query.shipmentStatus || '').trim();
  const conversationStatus = String(req.query.conversationStatus || '').trim();
  const paymentMode = String(req.query.paymentMode || '').trim();
  const page = Math.max(1, Number(req.query.page || 1));
  const perPage = Math.min(100, Math.max(5, Number(req.query.perPage || 15)));

  let list = store.db.shipments;
  if (search) {
    list = list.filter((s) => s.awb.toUpperCase().includes(search) || s.ndrId.toUpperCase().includes(search) || s.customerName.toUpperCase().includes(search));
  }
  if (reason) list = list.filter((s) => s.reasonCode === reason);
  if (brand) list = list.filter((s) => s.brand.toLowerCase() === brand.toLowerCase());
  if (language) list = list.filter((s) => s.language === language);
  if (shipmentStatus) list = list.filter((s) => s.shipmentStatus === shipmentStatus);
  if (conversationStatus) list = list.filter((s) => s.conversationStatus === conversationStatus);
  if (paymentMode) list = list.filter((s) => s.paymentMode === paymentMode);

  const total = list.length;
  const startIdx = (page - 1) * perPage;
  const data = list.slice(startIdx, startIdx + perPage);

  res.json({ data, total, page, perPage, totalPages: Math.max(1, Math.ceil(total / perPage)) });
}));

app.get('/api/shipments/:awb', wrap((req, res) => {
  const shipment = store.db.shipments.find((s) => s.awb === req.params.awb);
  if (!shipment) return res.status(404).json({ error: 'Shipment not found' });
  res.json(shipment);
}));

app.get('/api/shipments/:awb/timeline', wrap((req, res) => {
  const events = store.db.shipment_timelines
    .filter((t) => t.awb === req.params.awb)
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  res.json({ awb: req.params.awb, events });
}));

// ---------------- CONVERSATIONS & CHAT ----------------
app.get('/api/conversations', wrap((req, res) => {
  const status = String(req.query.status || '').trim();
  const requiresHuman = String(req.query.requiresHuman || '').trim();
  const search = String(req.query.search || '').trim().toUpperCase();

  let list = [...store.db.conversations].sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));
  if (status) list = list.filter((c) => c.status === status);
  if (requiresHuman === 'true') list = list.filter((c) => c.requiresHuman || c.status === 'HUMAN_TAKEOVER');
  if (search) {
    list = list.filter((c) => c.awb.toUpperCase().includes(search) || c.customerName.toUpperCase().includes(search) || c.brand.toUpperCase().includes(search));
  }
  res.json({ data: list });
}));

app.get('/api/conversations/:id', wrap((req, res) => {
  const conv = store.db.conversations.find((c) => c.id === req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });
  const messages = store.db.messages.filter((m) => m.conversationId === conv.id);
  const shipment = store.db.shipments.find((s) => s.awb === conv.awb);
  res.json({ conversation: conv, messages, shipment });
}));

const startConvSchema = z.object({
  awb: z.string().min(3).max(64),
  language: z.enum(['en', 'hi', 'hinglish', 'ta']).optional(),
  forceRestart: z.boolean().optional(),
});

app.post('/api/conversations', wrap(async (req, res) => {
  const parsed = startConvSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request body', details: parsed.error.flatten() });
  const result = await startConversationForAwb({
    awb: parsed.data.awb,
    preferredLanguage: parsed.data.language as SupportedLanguage | undefined,
    forceRestart: parsed.data.forceRestart,
  });
  res.json(result);
}));

const sendMessageSchema = z.object({
  text: z.string().min(1).max(2000),
  sender: z.enum(['CUSTOMER', 'OPERATOR']).optional(),
});

app.post('/api/conversations/:id/messages', wrap(async (req, res) => {
  const parsed = sendMessageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Message text is required', details: parsed.error.flatten() });
  const result = await processCustomerMessage({
    conversationId: String(req.params.id),
    text: parsed.data.text,
    sender: parsed.data.sender || 'CUSTOMER',
    preferLiveGemini: true,
  });
  res.json(result);
}));

app.post('/api/conversations/:id/takeover', wrap((req, res) => {
  const conv = store.db.conversations.find((c) => c.id === req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });
  const shipment = store.db.shipments.find((s) => s.awb === conv.awb);
  conv.aiPaused = true;
  conv.requiresHuman = true;
  conv.status = 'HUMAN_TAKEOVER';
  conv.outcome = 'HUMAN_TAKEOVER';
  conv.lastMessageAt = new Date().toISOString();
  if (shipment) {
    shipment.conversationStatus = 'HUMAN_TAKEOVER';
    shipment.lastUpdated = conv.lastMessageAt;
  }
  store.db.messages.push({
    id: `msg-${Date.now()}-to`,
    conversationId: conv.id,
    sender: 'SYSTEM',
    text: 'Operator took over this conversation. Automated AI replies are paused.',
    language: conv.language,
    timestamp: conv.lastMessageAt,
    deliveryStatus: 'DELIVERED',
  });
  store.addTimeline({
    awb: conv.awb,
    eventType: 'HUMAN_TAKEOVER',
    title: 'Human operator took over',
    detail: 'AI responses paused by operator',
    timestamp: conv.lastMessageAt,
    actor: 'OPERATOR',
  });
  store.schedulePersist();
  res.json({ conversation: conv });
}));

app.post('/api/conversations/:id/resume', wrap((req, res) => {
  const conv = store.db.conversations.find((c) => c.id === req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });
  const shipment = store.db.shipments.find((s) => s.awb === conv.awb);
  conv.aiPaused = false;
  conv.requiresHuman = false;
  conv.status = shipment?.optedOut ? 'OPTED_OUT' : 'ACTIVE';
  conv.lastMessageAt = new Date().toISOString();
  if (shipment && !shipment.optedOut) {
    shipment.conversationStatus = 'ACTIVE';
    shipment.lastUpdated = conv.lastMessageAt;
  }
  store.db.messages.push({
    id: `msg-${Date.now()}-res`,
    conversationId: conv.id,
    sender: 'SYSTEM',
    text: 'AI agent resumed by operator.',
    language: conv.language,
    timestamp: conv.lastMessageAt,
    deliveryStatus: 'DELIVERED',
  });
  store.addTimeline({
    awb: conv.awb,
    eventType: 'AI_RESUMED',
    title: 'AI conversation resumed',
    detail: 'Operator handed conversation back to Gemini agent',
    timestamp: conv.lastMessageAt,
    actor: 'OPERATOR',
  });
  store.schedulePersist();
  res.json({ conversation: conv });
}));

// ---------------- TMS INTEGRATION ----------------
app.get('/api/tms/status', wrap((_req, res) => {
  res.json({
    baseUrl: tmsClient.baseUrl,
    connected: Boolean(tmsClient.getActiveApiKey()),
    tenantId: store.db.meta.tenantId,
    hasApiKey: Boolean(tmsClient.getActiveApiKey()),
    geminiConfigured: isGeminiConfigured(),
    geminiModel: getGeminiModelName(),
    evalEndpointsEnabled: isEvalEnabled(),
    rateLimitPerMin: 30,
    requestsUsedLastMin: tmsClient.requestsUsedLastMin,
    totalSyncedRecords: store.db.shipments.filter((s) => s.source === 'TMS_LIVE').length,
    totalAvailableInTms: store.db.meta.tmsTotalAvailable,
    lastSyncAt: store.db.meta.lastSyncAt,
    lastError: store.db.meta.lastError,
    storageMode: 'JSON_DOCUMENT_STORE',
  });
}));

app.get('/api/tms/operations', wrap((_req, res) => {
  res.json({ data: store.db.tms_operations.slice(0, 100) });
}));

app.post('/api/tms/tenant', wrap(async (_req, res) => {
  const tenant = await tmsClient.ensureSandboxTenant(true);
  res.json({ tenantId: tenant.tenantId, ndrEvents: tenant.ndrEvents });
}));

app.post('/api/tms/sync', wrap(async (req, res) => {
  const pages = Math.min(5, Math.max(1, Number(req.body?.pages || 1)));
  const result = await tmsClient.syncPages(pages);
  res.json(result);
}));

app.post('/api/tms/pincode', wrap(async (req, res) => {
  const pincode = String(req.body?.pincode || '').trim();
  if (!/^[1-9]\d{5}$/.test(pincode)) {
    return res.status(400).json({ error: 'Enter a valid 6-digit Indian pincode.' });
  }
  const result = await tmsClient.checkPincodeServiceability(pincode);
  res.json(result);
}));

const createSandboxNdrSchema = z.object({
  reasonCode: z.enum(['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'CUSTOMER_REFUSED', 'CUSTOMER_NOT_ORDERED', 'COD_NOT_READY']),
  language: z.enum(['en', 'hi', 'hinglish', 'ta']),
  customerName: z.string().min(2).max(60),
});

app.post('/api/tms/sandbox-ndr', wrap(async (req, res) => {
  const parsed = createSandboxNdrSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
  const shipment = await tmsClient.createSandboxNdr(
    parsed.data.reasonCode as NdrReason,
    parsed.data.language,
    parsed.data.customerName,
  );
  res.json({ shipment });
}));

const diagnosticsSchema = z.object({
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit Indian pincode.').optional(),
  awb: z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9_-]+$/, 'Invalid AWB format.').optional(),
});

app.post('/api/tms/diagnostics', wrap(async (req, res) => {
  const rawBody = {
    pincode: typeof req.body?.pincode === 'string' && req.body.pincode.trim() ? req.body.pincode.trim() : undefined,
    awb: typeof req.body?.awb === 'string' && req.body.awb.trim() ? req.body.awb.trim() : undefined,
  };
  const parsed = diagnosticsSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstErr = parsed.error.issues[0]?.message || 'Invalid diagnostic parameters.';
    return res.status(400).json({ error: firstErr });
  }
  const report = await tmsClient.runDiagnostics({
    pincode: parsed.data.pincode,
    awb: parsed.data.awb,
  });
  res.json(report);
}));

app.get('/api/tms/diagnostics/traces', wrap((_req, res) => {
  res.json({ data: tmsClient.getHttpTraces() });
}));

app.delete('/api/tms/diagnostics/traces', wrap((_req, res) => {
  tmsClient.clearHttpTraces();
  res.json({ cleared: true });
}));

// ---------------- EVALUATIONS ----------------
app.get('/api/evaluations', wrap((_req, res) => {
  res.json({ data: store.db.ai_evaluations });
}));

app.post('/api/evaluations/run', wrap(async (req, res) => {
  const mode = req.body?.mode === 'GEMINI_LIVE' ? 'GEMINI_LIVE' : 'RULE_BASELINE';
  const sampleLimit = Math.min(300, Math.max(5, Number(req.body?.sampleLimit || (mode === 'GEMINI_LIVE' ? 10 : 300))));
  const run = await runEvaluationHarness(mode, sampleLimit);
  res.json(run);
}));

// ---------------- BRAND CONFIGURATION ----------------
app.get('/api/brands', wrap((_req, res) => {
  res.json({ data: store.db.brand_configs });
}));

const brandSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(60),
  tone: z.enum(['friendly', 'formal', 'empathetic', 'concise']),
  supportedLanguages: z.array(z.enum(['en', 'hi', 'hinglish', 'ta'])).min(1),
  allowedActions: z.array(z.enum(['REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'SWITCH_TO_PREPAID', 'RTO_CONFIRMED'])).min(1),
  maxReminders: z.number().int().min(0).max(2),
  reminderDelayMinutes: z.number().int().min(15).max(1440),
  escalateAfterAttempts: z.number().int().min(1).max(5),
  escalateOnRefusal: z.boolean(),
});

app.post('/api/brands', wrap((req, res) => {
  const parsed = brandSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid brand configuration', details: parsed.error.flatten() });
  const now = new Date().toISOString();
  const idx = store.db.brand_configs.findIndex(
    (b) => b.id === parsed.data.id || b.name.toLowerCase() === parsed.data.name.toLowerCase(),
  );
  const record: BrandConfig = {
    id: parsed.data.id || `brand-${parsed.data.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
    name: parsed.data.name,
    tone: parsed.data.tone,
    supportedLanguages: parsed.data.supportedLanguages,
    allowedActions: parsed.data.allowedActions,
    maxReminders: parsed.data.maxReminders,
    reminderDelayMinutes: parsed.data.reminderDelayMinutes,
    escalateAfterAttempts: parsed.data.escalateAfterAttempts,
    escalateOnRefusal: parsed.data.escalateOnRefusal,
    updatedAt: now,
  };
  if (idx >= 0) store.db.brand_configs[idx] = record;
  else store.db.brand_configs.push(record);
  store.persistNow();
  res.json({ brand: record });
}));

// ---------------- MANDATORY AUTOMATED EVALUATION TEST HOOKS ----------------
const evalStartSchema = z.object({
  awb: z.string().min(1),
  tms_api_key: z.string().min(1),
});

app.post('/api/eval/conversations', wrap(async (req, res) => {
  if (!isEvalEnabled()) return res.status(404).json({ error: 'Evaluation endpoints are disabled.' });
  const parsed = evalStartSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'awb and tms_api_key are required.' });
  const started = await startConversationForAwb({
    awb: parsed.data.awb,
    tmsApiKeyOverride: parsed.data.tms_api_key,
    forceRestart: true,
  });
  res.json({
    conversation_id: started.conversation.id,
    messages: started.initialMessages.map((m) => ({ text: m.text })),
  });
}));

const evalMsgSchema = z.object({
  text: z.string().min(1),
});

app.post('/api/eval/conversations/:id/messages', wrap(async (req, res) => {
  if (!isEvalEnabled()) return res.status(404).json({ error: 'Evaluation endpoints are disabled.' });
  const parsed = evalMsgSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'text is required.' });
  const result = await processCustomerMessage({
    conversationId: String(req.params.id),
    text: parsed.data.text,
    sender: 'CUSTOMER',
    preferLiveGemini: true,
  });
  const replies = result.addedMessages
    .filter((m) => m.sender === 'AI' || m.sender === 'SYSTEM')
    .map((m) => ({ text: m.text }));
  res.json({ messages: replies });
}));

// Error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  const message = err?.message || 'Internal server error';
  const status = /not found/i.test(message) ? 404 : 500;
  res.status(status).json({ error: message });
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
    }
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dellivery NDR Rescue server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
