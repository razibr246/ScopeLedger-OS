# Architecture Decision Records (ADRs) — ScopeLedger OS

**Format:** Context → Decision → Consequences  
**Date:** 2026-12-29

---

## ADR-001: Fail-Closed Multi-Tenancy via PostgreSQL 18 `FORCE RLS` + Restricted `app_rw` Role

- **Status:** Accepted
- **Context:** The baseline `supabase/schema.sql` enables RLS on 37 tables but attaches `USING (TRUE) WITH CHECK (TRUE)` policies without `TO service_role`, effectively opening all tables to `PUBLIC`/`anon`/`authenticated`. Furthermore, no `tenant_id` column exists.
- **Decision:** Introduce `tenant_id` (leading column in composite PKs/FKs) on all tenant-scoped tables, create a restricted `app_rw` role (`NOSUPERUSER NOBYPASSRLS`), enable `FORCE ROW LEVEL SECURITY`, and enforce:
  `tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid`.
  Under PgBouncer transaction pooling, every transaction executes `SET LOCAL app.current_tenant_id`.
- **Consequences:**
  - *Positive:* Missing/blank tenant context fails closed (returns 0 rows, rejects writes). Protects against application-layer query bugs.
  - *Trade-off:* All server DB calls must set transaction-local tenant context; superuser/migration scripts remain isolated from runtime credentials.

---

## ADR-002: Pure Deterministic Release Policy Gate (Zero LLM / Zero Payment Tools)

- **Status:** Accepted
- **Context:** Letting an LLM directly decide whether to release milestone escrow funds exposes the platform to prompt injection (LLM01:2026), excessive agency (LLM06:2026), and automation bias (ASI09:2026).
- **Decision:** Separate AI evaluation from release authorization. Both `lib/release-policy-gate.ts` (TypeScript) and `services/ai-runtime/app/policy/release_gate.py` (Python) implement a pure deterministic gate:
  - Weights: `MUST = 2`, `OPTIONAL = 1`.
  - Scores: `PASS = 1.0`, `PARTIAL = 0.5`, `FAIL = 0.0`.
  - Missing or malformed verdicts for any locked criterion ID default strictly to `0.0` (fail-closed).
  - Release is eligible **only** if **every** `MUST` criterion is `1.0` **and** weighted score is `>= 80.0`.
  - Zero LLM calls and zero payment-provider tools are permitted inside the gate.
- **Consequences:**
  - *Positive:* Reproducible, auditable, mathematically provable gating invariant; immune to persuasive prompt-injection text.
  - *Trade-off:* Requires maintaining parity tests between TypeScript and Python implementations.

---

## ADR-003: Integer Minor-Unit Money Arithmetic (`BIGINT`)

- **Status:** Accepted
- **Context:** IEEE 754 floating-point math causes rounding drift (`0.1 + 0.2 !== 0.3`), unacceptable for estimates, fees, escrow ledgers, and 50/50 ERQ currency splits.
- **Decision:** Store and compute all monetary values strictly as integer minor units (`BIGINT` in PostgreSQL, safe integers in TypeScript `lib/money.ts` and Python `erq_pack.py`) with explicit ISO 4217 currency codes.
- **Consequences:**
  - *Positive:* Exact fee caps (`$150` = `15000` cents), exact `0` buyer fee checks, exact integer split reconciliation.
  - *Trade-off:* UI and API consumers must format minor units explicitly via `formatMoney()`.

---

## ADR-004: Dual-Rail Escrow State Machine (`BD_PSO_TCSA` & `STRIPE_CONNECT`)

- **Status:** Accepted
- **Context:** The baseline `escrows.sql` only models `pending/active/completed/cancelled` without payment rails, fee invariants, dispute/refund states, or immutable events.
- **Decision:** Implement an explicit transition table:
  `UNFUNDED -> FUNDING_PENDING -> HELD -> RELEASE_PENDING -> RELEASED | DISPUTE_HOLD | REFUNDED`.
  Enforce rail rules in both domain code and SQL `CHECK` constraints:
  - `BD_PSO_TCSA`: `buyer_fee_cents = 0` forced; minimum escrow trigger `>= 5,000 BDT`.
  - `STRIPE_CONNECT`: Separate Charges & Transfers; `0.5%` orchestration fee capped at `$150` per milestone.
- **Consequences:**
  - *Positive:* Regulatory compliance baked into schema and state machine invariants.
  - *Trade-off:* Adding a new payment rail requires an explicit migration and state-machine rule update.

---

## ADR-005: No Hard Deletes on Financial & Estimate Records

- **Status:** Accepted
- **Context:** Auditability and reconciliation require preserving the full history of issued quotes, estimates, and escrow ledger transitions.
- **Decision:** Enforce estimate lifecycle `draft -> sent -> accepted | rejected`. Return `405 Method Not Allowed` on `DELETE /api/accounts/[accountId]/estimates/[estimateId]`, and enforce no-delete triggers in PostgreSQL on estimates, line items, `escrow_events`, and `audit_logs`.
- **Consequences:**
  - *Positive:* Complete immutable financial trail suitable for disputes and regulatory exports.
  - *Trade-off:* Draft cleanup uses status rejection/archival rather than physical deletion.

---

## ADR-006: Mandatory `Idempotency-Key` & Constant-Time Webhook HMAC Verification

- **Status:** Accepted
- **Context:** Network retries on financial POST requests or payment webhooks can produce duplicate estimates or double fund releases.
- **Decision:** Require the `Idempotency-Key` header on `POST /api/accounts/[accountId]/estimates` backed by a unique DB constraint. Verify `POST /api/escrow/webhook` payloads with HMAC-SHA256 using `crypto.timingSafeEqual`, returning `401 Unauthorized` on missing or invalid signatures.
- **Consequences:**
  - *Positive:* Safe retries under flaky networks; prevents signature forgery and timing side-channels.
  - *Trade-off:* Clients must generate and persist UUID/opaque idempotency keys per logical write.

---

## ADR-007: Python FastAPI + Pydantic AI Sidecar (`services/ai-runtime`)

- **Status:** Accepted
- **Context:** Next.js Route Handlers are well suited for BFF auth, tenancy, and transactional CRUD, while AI orchestration, structured Pydantic evaluation, hybrid retrieval, and deterministic compliance hashing benefit from Python's ecosystem.
- **Decision:** Isolate AI workflows, provider-agnostic routing (`app/llm/router.py`), Scope Guard (`app/agents/scope_guard.py`), Python release gate (`app/policy/release_gate.py`), and ERQ Proof Pack generator (`app/compliance/erq_pack.py`) inside `services/ai-runtime/` with versioned YAML prompts under `ai/prompts/*/v1/prompt.yaml`.
- **Consequences:**
  - *Positive:* Fault isolation (LLM outages don't take down Next.js); clear security boundary preventing AI code from holding payment credentials.
  - *Trade-off:* Operational overhead of running a second service container alongside Next.js.

---

## ADR-008: Provider-Agnostic Tiered LLM Router with Circuit Breaker

- **Status:** Accepted
- **Context:** Hardcoding a single LLM provider creates vendor lock-in, single points of failure, and unpredictable token spend.
- **Decision:** Route AI tasks through `services/ai-runtime/app/llm/router.py` supporting tiered model profiles (fast/standard/reasoning), configurable fallback, token/cost accounting (`usage_records`), and a circuit breaker.
- **Consequences:**
  - *Positive:* Graceful degradation during provider incidents and transparent per-tenant cost tracking.
  - *Trade-off:* Requires prompt compatibility testing across configured providers.

---

## ADR-009: Mandatory Soft-Delete Filtering on Access & Role Queries

- **Status:** Accepted
- **Context:** Forensic audit revealed that `lib/permission-checker.ts`, `lib/access-control-server.ts`, `lib/server-guards.ts`, `lib/auth-server.ts`, and `lib/supabase-server.ts` query `account_members` and/or `user_roles` without `.is('removed_at', null)`, leaving revoked access active.
- **Decision:** Require `.is('removed_at', null)` on every active membership and role lookup, and namespace cache keys via `tenantKey(tenantId, namespace, id)`.
- **Consequences:**
  - *Positive:* Revoking an account member or role takes effect immediately at query time without stale ghost access.
  - *Trade-off:* Cache TTLs must remain short or be explicitly invalidated on role/membership removal.

---

## ADR-010: Route Handler Auth Must Pass `request` & Never Trust Body `callerId`

- **Status:** Accepted
- **Context:** Next.js 16 Route Handlers do not reliably support `next/headers` `cookies()` across all contexts, and baseline `components/project-escrow.tsx` comments proposed passing `callerId` in POST bodies.
- **Decision:** All API routes pass `request` explicitly to `requireAuthentication(request)` / `createApiSupabaseClient(request)`. Actor identity is always derived from the verified Supabase session cookie — never from request body fields.
- **Consequences:**
  - *Positive:* Eliminates BOLA identity-spoofing risks and ensures consistent session parsing.
  - *Trade-off:* Route handlers must propagate `request` through helper calls.
