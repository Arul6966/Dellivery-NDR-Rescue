# Dellivery NDR Rescue

AI-powered Non-Delivery Report (NDR) recovery platform built for the India AI Open challenge. It combines an interactive 3D operations command center (Three.js, Chart.js, GSAP), a multilingual Gemini AI customer conversation agent (English, Hindi Devanagari, Hinglish, Tamil script), real integration with the Dellivery Sandbox TMS API (`https://d2fx6o52qv8n2b.cloudfront.net`), human takeover workflows, brand-level policy enforcement, and automated evaluation test hooks.

## Runtime Architecture Note

- **Live Preview Runtime (Root App):** Runs immediately on port 3000 using Node.js + Express (`server.ts`), Vite + React + Tailwind v4, Three.js, Chart.js, GSAP, `@google/genai` (Interactions API), and a persistent MongoDB-shaped document store (`data/ndr_db.json`) so the entire platform works out of the box in AI Studio.
- **Java 21 + Spring Boot 3.3.5 + MongoDB Backend (`/backend`):** Included as a complete Maven project mirroring the MongoDB collections, `TmsClientService` (rate limiting, exponential backoff, `Idempotency-Key`, post-timeout `GET` verification), `GeminiAgentService`, `SecurityConfig`, `GlobalExceptionHandler`, and the exact `/api/eval/*` evaluation endpoints.
- **Discovery Document:** See `docs/discovery.md` for users, workflow gaps, pilot goals, scope, risks, and rollout plan.

## Live Modules

1. **Dashboard** — 3D futuristic autonomous truck + rotating India hub globe, live KPIs, Chart.js charts, activity feed.
2. **NDR Shipments** — Search by AWB, 6 filters, pagination, masked phones/addresses, shipment timeline modal.
3. **AI Conversations** — Inspect multilingual threads, AI confidence scores, outcomes, and per-thread token costs.
4. **Chat Simulator** — WhatsApp-style simulator with quick tests (English, Hindi, Hinglish, Tamil, Address Fix, STOP Opt-out), 3D neural-net inspector, and real TMS write-back confirmation.
5. **3D Tracking** — Animated composite delivery truck moving along a curved hub-to-destination route with audit timeline.
6. **TMS Integration** — Provision sandbox tenants, sync 50-record NDR pages, verify pincode serviceability, create fresh test NDRs, inspect idempotency audit logs.
7. **Analytics** — Re-attempt success rate, rescued vs total by reason, AI cost breakdown, multilingual mix.
8. **Human Takeover** — Escalation queue with pause/resume AI and manual operator responses.
9. **Brand Config** — Enforce per-brand tone, languages, escalation rules, and allowed TMS actions server-side.
10. **AI Evaluation** — Run the 300-sample multilingual gold evaluation harness (baseline or live Gemini batch) with zero fabricated scores.
11. **Settings** — Read-only environment status and evaluation hook contract reference.

## Automated Evaluation Endpoints

Controlled by `ENABLE_EVAL_ENDPOINTS=true`:

```http
POST /api/eval/conversations
{ "awb": "shipment_awb", "tms_api_key": "sandbox_api_key" }
→ { "conversation_id": "...", "messages": [{ "text": "..." }] }

POST /api/eval/conversations/{id}/messages
{ "text": "Customer message" }
→ { "messages": [{ "text": "..." }] }
```

## Running Locally in VS Code

### Option A: Live Full-Stack Preview (Node/Express + Vite)
1. Copy `.env.example` to `.env` and fill in `GEMINI_API_KEY` (optional: `TMS_API_KEY`).
2. Run:
   ```bash
   npm install
   npm run dev
   ```
3. Open `http://localhost:3000`.
4. Run unit tests:
   ```bash
   npx --yes tsx --test src/lib/ndrRules.test.ts
   ```

### Option B: Java 21 + Spring Boot 3 + MongoDB Backend (`/backend`)
1. Ensure **Java 21**, **Maven 3.9+**, and **MongoDB 7+** are installed and running locally (`mongod --dbpath ./mongo-data`).
2. Export environment variables:
   ```bash
   export MONGODB_URI="mongodb://localhost:27017/dellivery_ndr"
   export GEMINI_API_KEY="your-key"
   export GEMINI_MODEL="gemini-helium"
   export TMS_BASE_URL="https://d2fx6o52qv8n2b.cloudfront.net"
   export ENABLE_EVAL_ENDPOINTS=true
   export FRONTEND_ORIGIN="http://localhost:3000"
   ```
3. Start Spring Boot:
   ```bash
   cd backend
   mvn spring-boot:run
   ```
4. The Spring Boot API starts on `http://localhost:8080`.
