# Discovery Document — Dellivery NDR Rescue

## 1. Executive Summary & Client Goals
Dellivery processes high-volume e-commerce cash-on-delivery (COD) and prepaid shipments across India. When a delivery attempt fails, a Non-Delivery Report (NDR) is generated in the TMS. Without fast, structured, multilingual customer outreach, shipments lapse into Return to Origin (RTO), driving double-freight losses and poor shopper satisfaction.

**Pilot Success Targets:**
- Contact **100%** of NDR customers within **30 minutes** of failure.
- Reduce overall RTO rate from **31%** to **below 24%**.
- Achieve **> 70%** re-attempt delivery success rate.
- Maintain **median resolution time < 2 hours**.
- Keep AI conversation cost **below ₹10 per rescued shipment**.

## 2. Target Users
- **End Customers:** Indian shoppers receiving parcels who speak English, Hindi, Hinglish, or Tamil and prefer WhatsApp-style messaging over unexpected phone calls.
- **Operations Specialists:** Command-center staff handling escalated NDR exceptions, abusive chats, restricted brand overrides, and courier SLA follow-ups.
- **Brand Success Managers:** Merchant partners (e.g., Wakefit, Plum, boAt, Mamaearth, Lenskart) configuring tone, allowed recovery actions, and escalation policies.
- **Platform Engineers:** Teams auditing TMS idempotency, rate limits, privacy masking, and automated Gemini evaluation regressions.

## 3. Existing NDR Workflow & Operational Problems
1. Courier marks shipment as `NDR` (`CUSTOMER_NOT_REACHABLE`, `ADDRESS_ISSUE`, `COD_NOT_READY`, `CUSTOMER_REFUSED`, or `CUSTOMER_NOT_ORDERED`).
2. Operations teams export CSV lists once or twice a day and call customers manually.
3. **Key bottlenecks:** Delayed outreach (>12 hours), language mismatch with regional customers, unvalidated address edits sent to non-serviceable pincodes, duplicate re-attempt requests created after TMS timeouts, and no unified audit trail.

## 4. Scope vs. Non-Scope
**In Scope (Pilot):**
- Real-time paginated sync (`50/page`) from the Dellivery TMS API respecting 30 req/min limits.
- Multilingual Gemini AI recovery agent (English, Hindi Devanagari, Hinglish, Tamil script) with strict safety guardrails (no refund/discount promises, no fake reschedules).
- Deterministic validation for IST re-attempt dates (today to +3 days, excluding Sundays; morning/afternoon/evening) and 5-field address + pincode serviceability checks.
- Idempotent TMS write-backs (`Idempotency-Key`) with post-timeout `GET /v1/shipments/{awb}` state verification before any retry.
- Immediate `STOP` opt-out enforcement, single-reminder limit, human takeover console, and mandatory `/api/eval/*` automated evaluation hooks.

**Out of Scope (Pilot):**
- Automated refund initiation or promotional discount issuance.
- Live carrier-side OTP verification or payment gateway settlement reconciliation.
- Voice IVR calling (text/WhatsApp-style messaging only for Phase 1).

## 5. Risks & Mitigations
| Risk | Impact | Mitigation |
| --- | --- | --- |
| TMS flakiness (HTTP 500s / upstream timeouts) | Duplicate reschedules or false confirmations | Never confirm success before `GET` verification; on write timeout, probe state first and reuse identical `Idempotency-Key`. |
| TMS 30 req/min rate limit | Dropped syncs or 429 stalls | Sliding-window rate limiter + `Retry-After` respect + exponential backoff. |
| PII exposure to LLM or dashboard operators | Compliance & privacy breach | Mask phones/street lines in tables and logs; redact numbers before outbound Gemini prompts. |
| Hallucinated policies / abusive dialogues | Brand reputation damage | Deterministic pre/post guards block refund promises, stop opted-out outreach, and escalate abusive chats politely. |
| Unserviceable address update | Wasted second delivery attempt | Mandatory `GET /v1/pincodes/{pincode}` check before calling `POST /v1/shipments/{awb}/address`. |

## 6. Integration Assumptions & Pilot Rollout Strategy
- **Assumptions:** Dellivery TMS sandbox endpoints (`https://d2fx6o52qv8n2b.cloudfront.net`) represent the contract for production webhooks and REST write-backs. Customers interact on a single WhatsApp thread keyed by AWB/NDR ID.
- **Week 1 (Shadow & Eval):** Run the 300-sample multilingual evaluation harness and automated `/api/eval/*` test hooks against sandbox tenants; validate >85% outcome accuracy and zero duplicate writes.
- **Week 2 (10% Live Pilot):** Enable one brand (e.g., Wakefit) in Mumbai and Bengaluru with human takeover SLA < 15 minutes; monitor RTO delta and ₹/rescue.
- **Week 3–4 (Scale):** Expand to all 5 brands across English, Hindi, Hinglish, and Tamil corridors once median resolution holds below 2 hours and AI cost stays below ₹10/rescue.
