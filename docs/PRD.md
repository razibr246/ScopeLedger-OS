# Product Requirements Document (PRD) — ScopeLedger OS

**Product:** ScopeLedger OS (built on Kontrora PSA baseline)  
**Version:** 1.0  
**Status:** Architecture & MVP Delivery Specification  
**Primary Markets:** Bangladesh Software/Digital Services Export Market & Global Cross-Border Agencies

---

## 1. Problem Statement

Software agencies and digital-services exporters face three interlocking revenue failures:
1. **Unstructured Scoping & Scope Creep:** Client requests delivered over chat/email bypass signed Statements of Work (SOW), eroding margins without formal Change Orders.
2. **Ambiguous Milestone Sign-Off & Delayed Payouts:** Deliverables are approved subjectively without verifiable acceptance criteria, causing disputes, stalled escrow releases, and cash-flow gaps.
3. **Cross-Border Settlement & Compliance Friction:** Bangladesh-based exporters navigating Bangladesh Bank **PSD Circular No. 10** (local PSO/TCSA escrow rules with zero buyer fee) and **FEPD-1 Circular No. 22 (July 2026)** (50% USD ERQ / 50% BDT split with Export Proof Packs) lack deterministic tooling to calculate splits, enforce dual-rail fee rules, and generate auditable evidence.

Meanwhile, existing AI-assisted PSA tools allow probabilistic LLM outputs to directly mutate financial state or trigger blind one-click approvals, creating unacceptable security and liability risks.

---

## 2. Product Vision & Principles

**ScopeLedger OS** turns every project engagement into a cryptographically auditable, dual-rail, AI-assisted revenue ledger:
1. **Deterministic Money & Policy:** Zero floating-point arithmetic; zero LLM calls or payment tools inside the release policy gate.
2. **Fail-Closed Multi-Tenancy:** Every table, cache key, vector search, and API route enforces hard tenant boundaries (`FORCE ROW LEVEL SECURITY` + explicit `account_id` / `tenant_id` scoping).
3. **Strategic-Friction Human-in-the-Loop (HITL):** AI assists with scope-creep detection, deliverable verification, and Change Order drafting, while human approvers see verbatim clause citations and MUST criteria verdicts before releasing funds.
4. **Dual-Rail Native:** First-class support for both `BD_PSO_TCSA` (zero buyer fee, `>= 5,000 BDT` escrow trigger) and `STRIPE_CONNECT` (Separate Charges & Transfers, 0.5% orchestration fee capped at `$150` per milestone).

---

## 3. Target Personas

| Persona | Role | Core Jobs-to-be-Done |
|---|---|---|
| **Agency Owner / Executive** | `Superadmin` / `Executive Director` | Track revenue pipeline, prevent margin leakage, monitor ERQ USD retention, review audit trails. |
| **Account Manager** | `Account Manager` | Create/send estimates, manage client communication, issue draft Change Orders on scope creep. |
| **Delivery / Project Manager** | `Project Manager` | Author SOWs with locked acceptance criteria, review AI verification reports, coordinate milestone submissions. |
| **External Client (Buyer)** | `Client` | Review/accept/reject estimates, fund milestones, inspect evidence-backed verification reports, approve or dispute releases. |
| **Compliance / Finance Officer** | Finance Role (`finance:*`) | Reconcile escrow ledgers, export July 2026 50% ERQ Proof Packs, verify immutable audit logs. |

---

## 4. Functional Requirements

### FR-1: Account-Scoped Estimates & Line Items (Core Assignment Slice)
- **Account-bound:** Every estimate belongs strictly to an `account_id` (and `tenant_id` in the multi-tenant schema), with an optional `project_id` FK.
- **Minor-unit pricing:** All unit prices, subtotals, discounts, tax amounts, and totals stored and calculated as integer `BIGINT` minor units with explicit ISO 4217 currency code.
- **Lifecycle:** Strictly `draft -> sent -> accepted | rejected`. Terminal states (`accepted`, `rejected`) cannot transition further.
- **No hard deletes:** `DELETE` returns `405 Method Not Allowed` at the API level; database triggers prevent row deletion.
- **Idempotent creation:** `POST /api/accounts/[accountId]/estimates` requires an `Idempotency-Key` header and guarantees duplicate keys return the original result without creating duplicate records.
- **Filtering & pagination:** Server-side `GET` list supporting `status`, `projectId`, `currency`, and cursor/limit pagination scoped strictly to the account boundary.
- **Account-context UI:** Dedicated UI under `app/accounts/[accountId]` for listing estimates, creating drafts, and editing line items with live integer-safe totals.

### FR-2: SOW Ingestion, Clause Locking & Acceptance Criteria
- Structured storage of `sows`, `sow_clauses`, and `acceptance_criteria` linked to projects/accounts.
- Each criterion carries a locked ID, description, and priority (`MUST` weight = `2`, `OPTIONAL` weight = `1`).
- Verbatim clause chunks indexed in PostgreSQL `pgvector` (`vector(1024)` HNSW) + `tsvector` GIN for hybrid Reciprocal Rank Fusion (RRF) retrieval.

### FR-3: Scope Guard (AI Scope-Creep Detection)
- API endpoint `POST /api/scope-guard/check` delegates to the Python AI runtime (`services/ai-runtime`).
- Classifies incoming client/team requests against locked SOW clauses using **untrusted-data delimiting** to defeat prompt injection.
- Returns structured classification (`in_scope`, `potential_creep`, `out_of_scope`), confidence score, **verbatim clause citations**, and a **draft Change Order** when creep is detected.

### FR-4: Deterministic Release Policy Gate
- Pure, deterministic evaluator implemented identically in TypeScript (`lib/release-policy-gate.ts`) and Python (`services/ai-runtime/app/policy/release_gate.py`).
- **Fail-closed rules:**
  - Every locked criterion ID must have a valid parsed verdict (`PASS = 1.0`, `PARTIAL = 0.5`, `FAIL = 0.0`). Missing or malformed verdicts default strictly to `0.0`.
  - Every `MUST` criterion **must** score `1.0` (`PASS`). A single `MUST` failure blocks release regardless of overall weighted score.
  - Weighted score threshold: `>= 80.0` (`MUST` weight = `2`, `OPTIONAL` weight = `1`).
  - Zero LLM calls and zero payment-provider tool calls permitted inside the gate.

### FR-5: Dual-Rail Escrow State Machine & Webhooks
- Explicit state transitions: `UNFUNDED -> FUNDING_PENDING -> HELD -> RELEASE_PENDING -> RELEASED | DISPUTE_HOLD | REFUNDED`.
- **Rail invariants:**
  - `BD_PSO_TCSA`: Buyer fee **forced to `0`** (enforced in both TypeScript domain logic and SQL `CHECK` constraint); minimum escrow trigger `>= 5,000 BDT` (`500000` paisa).
  - `STRIPE_CONNECT`: Separate Charges & Transfers; `0.5%` orchestration fee **capped at `$150` (`15000` cents) per milestone**.
- **Webhook verification:** `POST /api/escrow/webhook` verifies HMAC-SHA256 signatures using constant-time `timingSafeEqual`; missing/invalid signatures return `401 Unauthorized`.

### FR-6: Bangladesh Bank July 2026 ERQ Export Proof Pack
- Implements exact integer arithmetic for **FEPD-1 Circular No. 22 (July 2026)**: `50%` USD Retention (ERQ) / `50%` BDT Conversion split.
- Generates a deterministic **SHA-256 hash manifest** over invoice, milestone, SOW, verification report, and FX settlement fields for audit and bank submission.
- Exposed via `POST /api/compliance/erq-pack` and Python `/v1/compliance/erq-pack`.

### FR-7: RBAC & Multi-Tenant Authorization
- Extend `Permission` enum with granular financial, estimate, escrow, SOW, AI, and ERQ permissions.
- Every API route derives the actor strictly from `requireAuthentication(request)` (never from request body fields like `callerId`).
- Soft-deleted `account_members` and `user_roles` (`removed_at IS NOT NULL`) must never grant access.

### FR-8: Bilingual Accessibility & Strategic-Friction HITL UX
- WCAG 2.2 AA baseline targets across all new account/estimate/escrow views.
- Support for **Noto Sans Bengali** typography and bilingual status/evidence labels where applicable.
- Escrow approval actions require deliberate review of MUST criteria verdicts and verbatim clause citations (avoiding single-click blind AI sign-off).

---

## 5. Non-Functional Requirements (NFRs)

| Category | Requirement |
|---|---|
| **Security** | Zero open `USING (TRUE)` RLS policies; `FORCE ROW LEVEL SECURITY` on all tenant tables; constant-time webhook HMAC verification; strict Zod 4 validation on all inputs; untrusted-data framing for all LLM prompts. |
| **Correctness** | Integer minor-unit arithmetic (`BIGINT` in SQL, safe integer checks in TS/Python); deterministic policy gate parity between TS and Python; idempotent estimate creation and webhook handling. |
| **Observability** | Structured JSON error envelopes with request trace IDs; append-only `audit_logs`, `escrow_events`, `agent_runs`, and `agent_steps` tables. |
| **Reliability** | Circuit breaker + provider-agnostic fallback in LLM router; PgBouncer transaction pooling compatibility with `SET LOCAL app.current_tenant_id`; health/readiness endpoints (`/healthz`, `/readyz`). |
| **Privacy / Compliance** | PDPA 2025 alignment (`consent_records`, data minimization, tenant-scoped deletion policies excluding immutable financial logs); Bangladesh Bank PSD Circular No. 10 & FEPD-1 Circular No. 22 compliance. |
| **Performance** | Hybrid pgvector HNSW (`vector(1024)`) + `tsvector` GIN search; server-side filtered pagination on estimates; zero redundant `getSession()` calls in route guards. |

---

## 6. Out of Scope (v1)

- Live production Stripe Connect merchant onboarding and real-money bank settlement rails (sandbox/adapters and deterministic state machine are in scope).
- Automated tax filing or multi-jurisdiction VAT engine beyond line-item tax basis points / integer amounts.
- Full replacement of legacy workflow builder UI (remediated only at the documented audit level).
- Unsupervised autonomous fund release by an LLM agent (explicitly forbidden by architecture).

---

## 7. Release Phases

1. **Phase 0 (Baseline Hardening & Docs):** Forensic audit, PRD, Architecture, Threat Model, ADRs, research synthesis.
2. **Phase 1 (Data & Domain Core):** Ordered PostgreSQL 18 + pgvector migrations (`0001`–`0005`), Docker Compose infra, TypeScript domain modules (`money`, `tenant-cache`, `estimates`, `escrow-state-machine`, `release-policy-gate`), Zod 4 schemas, extended RBAC permissions, Vitest suite.
3. **Phase 2 (AI Runtime & API Surface):** Python FastAPI + Pydantic AI sidecar with deterministic policy gate, Scope Guard, ERQ Proof Pack, versioned prompts, pytest suite; Next.js API routes with `Idempotency-Key`, RBAC, account boundary checks, and HMAC webhook verification.
4. **Phase 3 (UI & End-to-End Verification):** Account-scoped Estimates UI, upgraded Project Escrow UI with strategic-friction HITL evidence view, automated verification across typecheck, lint, Vitest, and pytest.
