# ScopeLedger OS (Kontrora PSA)

**AI-native Agency Professional Services Automation (PSA) with SOW-RAG Scope Guard, Deterministic Release Policy Gate, Non-Custodial Dual-Rail Escrow, and Bangladesh Bank July 2026 50% ERQ Proof Packs.**

ScopeLedger OS evolves the Kontrora baseline (Next.js 16 App Router, React 19, TypeScript 5, Tailwind CSS 3, Supabase, Zod 4, Vitest 3) into a fail-closed, multi-tenant revenue ledger engineered for both **global cross-border agencies** and **Bangladesh software/digital-services exporters**.

---

## 1. Product Overview & Value Proposition

| Capability | What It Does | Why It Matters |
|---|---|---|
| **Account-Scoped Estimates** | Minor-unit (`BIGINT`) estimates & line items under `app/accounts/[accountId]/estimates`, strict `draft → sent → accepted \| rejected` lifecycle, no hard deletes, mandatory `Idempotency-Key` | Eliminates floating-point drift, duplicate billing writes, and destructive history loss |
| **SOW-RAG Scope Guard** | Compares incoming client requests against locked SOW clauses using untrusted-data delimiters (`<untrusted_client_request>`) + verbatim citations + 1-click draft Change Orders | Stops silent margin erosion and defeats prompt-injection overrides |
| **Deterministic Release Policy Gate** | Pure code gate mirrored in TypeScript (`lib/release-policy-gate.ts`) and Python (`services/ai-runtime/app/policy/release_gate.py`): zero LLM calls, zero payment tools, missing/malformed verdicts = `0.0` fail-closed, every `MUST` = `1.0`, weighted score `>= 80.0` | Guarantees probabilistic AI output can never directly authorize fund release |
| **Non-Custodial Dual-Rail Escrow** | Explicit FSM (`UNFUNDED → FUNDING_PENDING → HELD → RELEASE_PENDING → RELEASED \| DISPUTE_HOLD \| REFUNDED`) supporting `STRIPE_CONNECT` (0.5% fee capped at `$150`/milestone) and `BD_PSO_TCSA` (forced `$0` buyer fee, `>= 5,000 BDT` trigger) | Native regulatory compliance baked into both domain code and SQL `CHECK` constraints |
| **July 2026 50% ERQ Proof Pack** | Exact integer 50% USD ERQ / 50% BDT conversion split calculator with canonical sorted-JSON SHA-256 hash manifest (configurable `BB_ERQ_CIRCULAR_REF`*) | Produces deterministic, tamper-evident export compliance packs without floating-point errors |
| **Strategic-Friction HITL UX** | WCAG 2.2 AA bilingual (`EN` / `বাংলা` with `Noto Sans Bengali` + `JetBrains Mono` `tabular-nums`) Command Center featuring an Evidence Diff Sheet with mandatory discrepancy acknowledgments before Release unlocks | Counteracts blind AI approval / automation bias while remaining calm and fast |

*\*Circular Reference Note: The original brief references Bangladesh Bank **FEPD-1 Circular No. 22**, while indexed Bangladesh Bank records cite **FEPD-1 Circular No. 26 (July 30, 2026)** superseding FE Circular No. 31/2025. The manifest generator parameterizes `BB_ERQ_CIRCULAR_REF` so compliance officers can set the active circular ID cleanly. See [docs/RESEARCH_SYNTHESIS.md](./docs/RESEARCH_SYNTHESIS.md).*

---

## 2. Architecture & Repository Layout

```text
.
├── app/
│   ├── scopeledger/page.tsx                          # Unified ScopeLedger OS Command Center (SANDBOX MODE)
│   ├── accounts/[accountId]/estimates/page.tsx       # Account-scoped Estimates UI
│   └── api/
│       ├── accounts/[accountId]/estimates/route.ts             # GET (filter/list), POST (Idempotency-Key), DELETE (405)
│       ├── accounts/[accountId]/estimates/[estimateId]/route.ts # GET, PATCH (lifecycle/draft), DELETE (405)
│       ├── escrow/evaluate/route.ts                  # POST rail validation + deterministic release policy gate
│       ├── escrow/webhook/route.ts                   # POST HMAC-SHA256 (timingSafeEqual) + idempotent replay guard
│       ├── scope-guard/check/route.ts                # POST untrusted-data-delimited scope-creep check
│       └── compliance/erq-pack/route.ts              # POST 50% USD ERQ / 50% BDT split + SHA-256 manifest
├── components/scopeledger/                           # WCAG 2.2 AA UI suite (EN/বাংলা, light/dark tokens)
│   ├── command-center.tsx                            # Unified shell, margin telemetry, dual-rail inspector
│   ├── estimates-workspace.tsx                       # Estimates list, filter, draft creation, line-item editor
│   ├── evidence-diff-sheet.tsx                       # Strategic-Friction HITL approval sheet
│   ├── live-activity-rail.tsx                        # Structured AI step rail (no private chain-of-thought)
│   ├── scope-guard-panel.tsx                         # Interactive SOW-RAG scope-creep checker
│   ├── erq-proof-pack-card.tsx                       # ERQ calculator + downloadable/printable proof pack
│   ├── domain-helpers.ts                             # Client-side integer math, SHA-256, policy gate mirror
│   ├── i18n.ts                                       # EN / বাংলা dictionary
│   └── tokens.css                                    # Contrast-checked light/dark design tokens
├── lib/
│   ├── money.ts                                      # Integer minor-unit arithmetic, ISO 4217 formatter, fee caps, ERQ split
│   ├── tenant-cache.ts                               # tenantKey(tenantId, ns, id) throwing on blank tenant
│   ├── estimates.ts                                  # Estimate types, lifecycle FSM, no-delete guard, totals calculator
│   ├── escrow-state-machine.ts                       # Dual-rail transition table & BD_PSO_TCSA / BDT rules
│   ├── release-policy-gate.ts                        # Deterministic fail-closed MUST-criteria gate (TS)
│   ├── permissions.ts                                # Extended Permission enum (estimates, escrow, AI, ERQ)
│   └── validation-schemas.ts                         # Centralized Zod 4 schemas (permissive uuidSchema preserved)
├── database/migrations/
│   ├── 0001_multi_tenant_core_rls_pgvector.sql       # app_rw (NOBYPASSRLS), FORCE RLS, pgvector(1024) HNSW + tsvector GIN
│   ├── 0002_estimates_and_line_items.sql             # Account-bound BIGINT estimates, no-delete trigger, idempotency_key
│   ├── 0003_sow_rag_and_verification.sql             # SOWs, clauses, criteria, submissions, agent runs, verification reports
│   ├── 0004_dual_rail_escrow_and_erq.sql             # Escrow ledgers (CHECK buyer_fee_cents = 0 for BD_PSO_TCSA), ERQ packs
│   └── 0005_audit_pdpa_and_llmops.sql                # Immutable audit_logs, consent_records, prompt_versions, usage_records
├── services/ai-runtime/                              # Python FastAPI + Pydantic AI sidecar
│   ├── pyproject.toml
│   ├── app/main.py                                   # /healthz, /readyz, /v1/policy/evaluate, /v1/scope-guard/check, /v1/compliance/erq-pack
│   ├── app/llm/router.py                             # TieredLLMRouter + 3-state CircuitBreaker + TokenCostTracker
│   ├── app/policy/release_gate.py                    # Pure deterministic fail-closed policy gate (Python)
│   ├── app/agents/scope_guard.py                     # Delimited scope-creep classifier + verbatim citations
│   ├── app/compliance/erq_pack.py                    # Exact integer 50% ERQ split + SHA-256 manifest
│   └── tests/                                        # unittest/pytest suites (20 tests passing)
├── ai/prompts/                                       # Versioned v1 YAML prompts (supervisor, scope_auditor, verifier, forecaster, bilingual_comms)
├── __tests__/                                        # Vitest unit tests (money, tenant-cache, estimates, escrow-state-machine, release-policy-gate)
├── docker-compose.yml                                # pgvector/pgvector:pg18, PgBouncer (transaction mode), Redis, MinIO
├── .env.example                                      # Startup-safe environment template (zero real secrets)
└── docs/
    ├── EXISTING_REPO_AUDIT.md                        # Evidence-based baseline forensic audit
    ├── PRD.md                                        # Product Requirements Document
    ├── ARCHITECTURE.md                               # System, component, ER, sequence & trust-boundary Mermaid diagrams
    ├── SECURITY_ARCHITECTURE.md                      # Four-OWASP threat model (Web 2025, API 2023, LLM 2026, Agentic 2026)
    ├── DATABASE.md                                   # Schema, FORCE RLS, PgBouncer & hybrid RRF SQL guide
    ├── DECISIONS.md                                  # Architecture Decision Records (ADRs 001–010)
    ├── RESEARCH_SYNTHESIS.md                         # Primary-source engineering & compliance synthesis
    └── COMPETITOR_ANALYSIS.md                        # Market & fee benchmarking
```

---

## 3. Security & Tenancy Review

### Honest Baseline Findings (Legacy Kontrora Repo)

Our forensic audit ([docs/EXISTING_REPO_AUDIT.md](./docs/EXISTING_REPO_AUDIT.md)) uncovered critical defects in the inherited baseline that **must be remediated before production launch**:

- **P0 — Open RLS Policies:** All 37 tables in legacy `supabase/schema.sql` (and `supabase/escrows.sql`) define `USING (TRUE) WITH CHECK (TRUE)` without `TO service_role`, applying to `PUBLIC` (`anon` and `authenticated`). No table uses `FORCE ROW LEVEL SECURITY` or `tenant_id`.
- **P0 — Client-Callable Privilege Escalation:** `lib/superadmin-utils.ts` uses the browser/anon `createClientSupabase()` client to write `departments`, `roles`, `user_roles`, and `user_profiles.is_superadmin`.
- **P0 — Revoked Access Remains Active:** `account_members` (`lib/permission-checker.ts`, `lib/access-control-server.ts`) and `user_roles` (`lib/server-guards.ts`, `lib/auth-server.ts`, `lib/supabase-server.ts`) omit `.is('removed_at', null)`.
- **P1 — Admin-Key Legacy Services & Stubs:** All 5 legacy `lib/*.js` services default to `createAdminSupabaseClient()` (bypassing RLS); `app/api/projects/[projectId]/escrow/route.js` returns `501` referencing a missing Go service; `components/project-escrow.tsx` has `TODO` handlers and comments proposing spoofable `callerId` in POST bodies.
- **P1 — Edge & Config Gaps:** `proxy.ts` checks only `sb-*` cookie presence and does not set CSP (despite comments); `next.config.ts` sets `typescript.ignoreBuildErrors: true` and `'unsafe-eval' 'unsafe-inline'` in production CSP.

### ScopeLedger OS Security Invariants (New Modules)

- **Fail-Closed Multi-Tenancy (`database/migrations/0001`):** Restricted `app_rw` role (`NOSUPERUSER NOBYPASSRLS`), `FORCE ROW LEVEL SECURITY`, and `tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid` using `SET LOCAL` inside transactions for PgBouncer transaction-pooling safety.
- **Tenant-Scoped Cache Keys (`lib/tenant-cache.ts`):** `tenantKey(tenantId, namespace, id)` throws loudly if `tenantId` is missing or blank.
- **No-Trust Route Auth & RBAC (`app/api/*`):** Every user-facing route passes `request` explicitly to `requireAuthentication(request)`, enforces granular `Permission` checks + `hasAccountAccessServer()`, validates bodies/queries with Zod 4, and emits structured `{ error: { code, message, trace_id } }` envelopes.
- **Idempotency & No Hard Deletes:** `POST /api/accounts/[accountId]/estimates` requires `Idempotency-Key` (replaying duplicate keys with `x-idempotent-replay: true`). `DELETE` returns `405 Method Not Allowed` at the API level and is blocked by DB triggers.
- **Webhook Cryptographic Verification:** `POST /api/escrow/webhook` verifies HMAC-SHA256 signatures over the raw body using `crypto.timingSafeEqual`, fails closed (`401` on invalid/missing signature, `500` if secret unset), and deduplicates `event_id`.
- **Zero-LLM Deterministic Policy Gate:** Release decisions execute pure deterministic math with zero LLM calls and zero payment-provider tools. Missing/malformed verdicts default strictly to `0.0`.
- **Hard-Enforced Dual-Rail Fee Rules:** `BD_PSO_TCSA` forces `buyer_fee_cents = 0` in both `lib/escrow-state-machine.ts` and a SQL `CHECK` constraint (`0004_dual_rail_escrow_and_erq.sql`).

---

## 4. How to Run Locally & Run Tests

### Prerequisites
- **Node.js** `20.9+`
- **Python** `3.12+` (or `uv`)
- **Docker** (optional, for local PostgreSQL 18 + pgvector, PgBouncer, Redis, MinIO)

### 1. Environment Setup
```bash
cp .env.example .env.local
# Populate Supabase / DB / webhook secrets (never commit real secrets)
```

### 2. Local Infrastructure (Docker Compose)
```bash
docker compose -f docker-compose.yml up -d
# Apply database/migrations/0001_*.sql through 0005_*.sql in order
```

### 3. Web App (Next.js 16)
```bash
npm install
npm run dev          # http://localhost:3000/scopeledger
```

### 4. Web Quality Checks & Tests
```bash
npx vitest run       # Domain unit tests (__tests__/*.test.ts)
npx tsc --noEmit     # Type-check (next.config.ts currently has ignoreBuildErrors: true)
npm run lint         # ESLint (unused-imports/no-unused-imports is an error)
npm run build        # Production build
```

> **Note on Dependency Registry:** Baseline `package.json` previously pinned `animation-timeline-composer@^1.4.0` (removed — only `0.0.0-stage` / `0.0.1-security` exist on npm). See board/verification logs (`docs/TEST_RESULTS.md` once published) for the exact install/test status of `@babel/code-frame` in this environment.

### 5. Python AI Runtime (`services/ai-runtime`)
```bash
cd services/ai-runtime

# Zero-dependency fallback test runner (works on system Python 3.12+):
python3 -m unittest discover -s tests -v

# With uv / pytest environment:
uv sync --extra dev
uv run pytest -v
uv run uvicorn app.main:app --reload --port 8080
```

---

## 5. Next Steps

1. **Stripe Connect Live KYC & Reconciliation:** Wire live Separate Charges & Transfers (`transfer_group` + `source_transaction`), automated ledger reconciliation jobs, and persistent DB-backed webhook `event_id` deduplication.
2. **Licensed Bangladesh PSO / TCSA Integration:** Integrate a licensed Payment System Operator partner for live `BD_PSO_TCSA` escrow funding/release (preserving `$0` buyer fee and `>= 5,000 BDT` rules) and bank-side ERQ submission workflows.
3. **Mobile Client (Expo SDK 55):** Ship a lightweight approval & Scope Guard companion app using the same strict server APIs and Strategic-Friction HITL Evidence Diff flow.
4. **Legacy Remediation & Hardening:** Replace open `USING (TRUE)` RLS policies in legacy `supabase/schema.sql`, delete/lock down `lib/superadmin-utils.ts`, add `.is('removed_at', null)` to legacy auth queries, migrate legacy `lib/*.js` services to caller-scoped TypeScript transactions, and adopt nonce-based CSP while removing `typescript.ignoreBuildErrors: true`.
5. **PDPA 2026 Self-Serve Export & Erasure:** Automate tenant-scoped personal data export and cryptographic redaction/erasure workflows while preserving immutable financial ledger records (`estimates`, `escrow_events`, `audit_logs`).
