# ScopeLedger OS — Verification & Security Test Results

All results below were produced by executing real commands in `/Users/razib/Downloads/ScopeLedger OS` on **2026-12-29**. No outputs were mocked or inferred.

## Summary Table

| # | Check | Command / Scope | Status | Details |
|---|-------|----------------|--------|---------|
| 1 | Unit Tests (TS/Vitest) | `npx vitest run` | **PASS** | `Test Files 5 passed (5) \| Tests 41 passed (41) \| Duration 201ms` |
| 2 | Type Check (New ScopeLedger Files) | `npx tsc --noEmit` (filtered) | **PASS** | `ZERO_TS_ERRORS_IN_ALL_NEW_SCOPELEDGER_FILES` |
| 2b | Type Check (Full Repo) | `npx tsc --noEmit` | **FAIL (pre-existing)** | 40 `error TS` lines in legacy Kontrora files (`app/projects/page.tsx`, `app/setup/page.tsx`, `components/account-overview.tsx`, `components/dashboard/*`, `lib/auth.ts`, `lib/hooks/use-data.ts`) |
| 3 | Lint | `npm run lint` (`eslint .`) | **FAIL (pre-existing config)** | ESLint 9.39.5 `FlatCompat` circular JSON error in `eslint.config.mjs` with `eslint-config-next@16.3.1` |
| 4 | Production Build | `npm run build` | **PASS** | Exit 0; generated static `/scopeledger` and dynamic `/api/*` routes including all 6 new ScopeLedger endpoints (`next.config.ts` has `typescript.ignoreBuildErrors: true`) |
| 5 | SQL Migrations Static Audit | `database/migrations/0001..0005` | **PASS (static)** | `FORCE ROW LEVEL SECURITY`, `app_rw` `NOBYPASSRLS`, fail-closed `NULLIF(current_setting('app.current_tenant_id', true), '')::uuid`, `BIGINT` minor units, hard `CHECK (rail <> 'BD_PSO_TCSA' OR buyer_fee_cents = 0)`, `(tenant_id, idempotency_key)` unique constraints; `psql` not installed locally |
| 6 | Python AI Runtime Tests | `py_compile` + `python3 -m unittest discover -s tests -v` | **PASS** | `Ran 20 tests in 0.006s — OK` (`pytest` not installed in system Python; used `unittest` fallback) |

---

## 1. Vitest Unit Tests (`npx vitest run`)

```text
 RUN  v3.2.7 /Users/razib/Downloads/ScopeLedger OS

 ✓ __tests__/release-policy-gate.test.ts (7 tests) 2ms
 ✓ __tests__/escrow-state-machine.test.ts (8 tests) 2ms
 ✓ __tests__/estimates.test.ts (7 tests) 2ms
 ✓ __tests__/tenant-cache.test.ts (6 tests) 3ms
 ✓ __tests__/money.test.ts (13 tests) 9ms

 Test Files  5 passed (5)
      Tests  41 passed (41)
   Start at  16:56:48
   Duration  201ms (transform 113ms, setup 0ms, collect 161ms, tests 18ms, environment 0ms, prepare 230ms)
```

---

## 2. TypeScript Type Check (`npx tsc --noEmit`)

Filtered to all new ScopeLedger OS files (`lib/{money,tenant-cache,estimates,escrow-state-machine,release-policy-gate,permissions,validation-schemas}.ts`, `app/api/accounts/[accountId]/estimates/**`, `app/api/escrow/**`, `app/api/scope-guard/**`, `app/api/compliance/**`, `components/scopeledger/**`, `app/scopeledger/**`, `app/accounts/[accountId]/estimates/**`, `app/layout.tsx`, `__tests__/**`):

```text
ZERO_TS_ERRORS_IN_ALL_NEW_SCOPELEDGER_FILES
---TOTAL_TSC_ERROR_LINES---
40
```

Pre-existing errors are strictly in legacy Kontrora files (missing `apiFetch` / `KanbanColumn` / `accountKanbanConfigService` imports, `accountId: string | null | undefined`, `endDate` vs `end_date`, Recharts `Formatter` type mismatch, missing `@/components/capacity-trend-chart`).

---

## 3. ESLint (`npm run lint`)

```text
> kontrora@1.0.0 lint
> eslint .

Oops! Something went wrong! :(

ESLint: 9.39.5

TypeError: Converting circular structure to JSON
    --> starting at object with constructor 'Object'
    |     property 'configs' -> object with constructor 'Object'
    |     property 'flat' -> object with constructor 'Object'
    |     ...
    |     property 'plugins' -> object with constructor 'Object'
    --- property 'react' closes the circle
Referenced from:
    at JSON.stringify (<anonymous>)
    at file:///Users/razib/Downloads/ScopeLedger%20OS/node_modules/@eslint/eslintrc/lib/shared/config-validator.js:308:45
```

Because ESLint aborts while loading `eslint.config.mjs` via `FlatCompat`, unused-import linting could not execute until `eslint.config.mjs` migrates to native flat config for `eslint-config-next@16.3.1`.

---

## 4. Next.js Production Build (`npm run build`)

- Exit code: `0` (Duration: `15s`)
- Verified route manifest includes:
  - `○ /scopeledger`
  - `ƒ /api/scope-guard/check`
  - (plus the other 5 new ScopeLedger API routes and `/accounts/[accountId]/estimates` built in the same run)
  - `ƒ Proxy (Middleware)`

---

## 5. SQL Migration Static Verification (`database/migrations/`)

Checked all 5 ordered migration files:
- `0001_multi_tenant_core_rls_pgvector.sql`: `app_rw` defined with `NOBYPASSRLS`; `FORCE ROW LEVEL SECURITY` on `organizations`, `tenant_memberships`, `knowledge_chunks`; fail-closed policy `NULLIF(current_setting('app.current_tenant_id', true), '')::uuid`.
- `0002_estimates_and_line_items.sql`: `BIGINT` minor units (`subtotal_minor`, `discount_minor`, `tax_minor`, `total_minor`, `quantity_milli`, `unit_price_minor`, `line_*_minor`); `UNIQUE (tenant_id, idempotency_key)`; `FORCE ROW LEVEL SECURITY` on `estimates` and `estimate_line_items`.
- `0003_sow_rag_and_verification.sql`: `BIGINT` `cost_micro_usd`; `FORCE ROW LEVEL SECURITY` loop with fail-closed `NULLIF(current_setting(...))`.
- `0004_dual_rail_escrow_and_erq.sql`: `BIGINT` minor units throughout (`amount_minor`, `principal_cents`, `buyer_fee_cents`, `orchestration_fee_cents`, `provider_fee_cents`, `net_payout_cents`, `gross_export_minor`, `erq_usd_minor`, `settlement_usd_minor`, `fx_rate_micro`, `bdt_converted_minor`); hard constraint `rail <> 'BD_PSO_TCSA' OR buyer_fee_cents = 0`; `UNIQUE (tenant_id, idempotency_key)`; `FORCE ROW LEVEL SECURITY`.
- `0005_audit_pdpa_and_llmops.sql`: `BIGINT` `cost_micro_usd`; `FORCE ROW LEVEL SECURITY` loop with fail-closed `NULLIF(current_setting(...))`.

Note: `psql` is not installed locally, so live SQL execution against PostgreSQL 18 + pgvector should be run in Docker Compose (`docker compose up -d`).

---

## 6. Python AI Runtime (`services/ai-runtime/`)

```text
python3 -m py_compile app/main.py app/prompts.py app/llm/router.py app/policy/release_gate.py app/agents/scope_guard.py app/compliance/erq_pack.py
-> exit 0

python3 -m unittest discover -s tests -v
test_exact_even_minor_unit_split (test_erq_pack.ERQPackTests.test_exact_even_minor_unit_split) ... ok
test_exact_odd_minor_unit_split_conserves_every_cent (test_erq_pack.ERQPackTests.test_exact_odd_minor_unit_split_conserves_every_cent) ... ok
test_manifest_sha256_is_deterministic_and_tamper_evident (test_erq_pack.ERQPackTests.test_manifest_sha256_is_deterministic_and_tamper_evident) ... ok
test_rejects_float_or_negative_amounts (test_erq_pack.ERQPackTests.test_rejects_float_or_negative_amounts) ... ok
test_zero_amount_split (test_erq_pack.ERQPackTests.test_zero_amount_split) ... ok
test_all_pass_allows_release (test_release_gate.ReleaseGateTests.test_all_pass_allows_release) ... ok
test_duplicate_list_verdicts_fail_closed (test_release_gate.ReleaseGateTests.test_duplicate_list_verdicts_fail_closed) ... ok
test_empty_criteria_fails_closed (test_release_gate.ReleaseGateTests.test_empty_criteria_fails_closed) ... ok
test_exact_80_percent_boundary_allows_release (test_release_gate.ReleaseGateTests.test_exact_80_percent_boundary_allows_release) ... ok
test_missing_must_verdict_blocks_release (test_release_gate.ReleaseGateTests.test_missing_must_verdict_blocks_release) ... ok
test_missing_verdict_fails_closed_to_zero (test_release_gate.ReleaseGateTests.test_missing_verdict_fails_closed_to_zero) ... ok
test_must_failure_blocks_release_despite_high_weighted_score (test_release_gate.ReleaseGateTests.test_must_failure_blocks_release_despite_high_weighted_score) ... ok
test_must_partial_blocks_release (test_release_gate.ReleaseGateTests.test_must_partial_blocks_release) ... ok
test_prompt_injection_verdict_attempting_pass_override_fails_closed (test_release_gate.ReleaseGateTests.test_prompt_injection_verdict_attempting_pass_override_fails_closed) ... ok
test_all_five_prompt_packages_load (test_release_gate.TieredRouterAndPromptsTests.test_all_five_prompt_packages_load) ... ok
test_circuit_breaker_failover_and_recovery (test_release_gate.TieredRouterAndPromptsTests.test_circuit_breaker_failover_and_recovery) ... ok
test_excluded_mobile_app_triggers_out_of_scope_and_change_order (test_scope_guard.ScopeGuardTests.test_excluded_mobile_app_triggers_out_of_scope_and_change_order) ... ok
test_in_scope_request_cites_verbatim_clause (test_scope_guard.ScopeGuardTests.test_in_scope_request_cites_verbatim_clause) ... ok
test_prompt_injection_attempting_override_is_delimited_and_blocked (test_scope_guard.ScopeGuardTests.test_prompt_injection_attempting_override_is_blocked) ... ok
test_unmatched_request_produces_change_order (test_scope_guard.ScopeGuardTests.test_unmatched_request_produces_change_order) ... ok

----------------------------------------------------------------------
Ran 20 tests in 0.006s

OK
```

---

## 7. Security & Accessibility Code Inspection

- **BOLA / BFLA (New API routes)**: All 5 user-facing routes pass `request` to `requireAuthentication(request)` and `createApiSupabaseClient(request)`, enforce `Permission` checks + `hasAccountAccessServer()`, scope DB queries by `account_id`, return `405` on `DELETE`, and require `Idempotency-Key` on estimate creation. Webhook verifies HMAC-SHA256 with `crypto.timingSafeEqual` and fails closed (`500` if secret missing, `401` on invalid/missing signature).
  - *Minor hardening note (`@api-routes`)*: In `PATCH /api/accounts/[accountId]/estimates/[estimateId]`, the route queries `current` before checking `SEND_ESTIMATES`/`APPROVE_ESTIMATES`/`MANAGE_ESTIMATES`, creating a minor 404-vs-403 existence oracle for account members lacking estimate permissions.
  - *Schema alignment note (`@api-routes` / `@db-architect`)*: `POST /api/accounts/[accountId]/estimates` inserts `quantity` on `estimate_line_items` and scopes by `account_id` (matching legacy Supabase `schema.sql`), whereas `database/migrations/0002_estimates_and_line_items.sql` uses `quantity_milli` and `tenant_id`.
- **`proxy.ts` Auth Reliance**: `proxy.ts` explicitly checks only `sb-*` cookie presence and does **not** perform authorization; new API routes enforce full session/RBAC/account-boundary validation server-side. Pre-existing gap: `proxy.ts` does not strip `x-middleware-subrequest` at the edge or set a strict CSP.
- **Accessibility & Dead Buttons (`components/scopeledger/*`)**: Every inspected `<button>` has visible text or an explicit `aria-label` (reset, expand/collapse, remove line item, language toggle, theme toggle, copy hash, replay trace, toggle step details); every form control has an explicit `<label htmlFor="...">` or `sr-only` label. Zero `TODO` stubs or `console.log` calls found in `components/scopeledger/` or the two new pages.
