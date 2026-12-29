# Existing Repository Forensic Audit — Kontrora (`ScopeLedger OS`)

**Audit Date:** 2026-12-29  
**Auditor:** `@forensics`  
**Scope:** Read-only evidence-based baseline audit of configuration, database schema, RBAC/auth libraries, legacy `.js` services, and escrow API/UI stubs.  
**Constraint:** Every claim in this document is verified directly from repository source files read during this audit.

---

## 1. Executive Summary

Kontrora (`package.json`: `"name": "kontrora"`, `"version": "1.0.0"`) is a Next.js 16.3.1 (App Router) + React 19.2.7 + Supabase PSA platform transitioning into **ScopeLedger OS**. While the baseline repository provides a substantial operational scaffold (37 tables in `supabase/schema.sql`, hybrid RBAC abstractions, workflow engine, and Zod 4 validation), **it is NOT currently safe for multi-tenant SaaS or money-touching production workloads**.

### Critical Findings Snapshot

| Severity | Finding Count | Headline Risks |
|---|---|---|
| **P0 — Critical** | 4 | (1) RLS policies on all 37 tables use `USING (TRUE) WITH CHECK (TRUE)` without `TO service_role`, applying to `PUBLIC`/`anon`/`authenticated`; (2) `lib/superadmin-utils.ts` uses the browser/anon client (`createClientSupabase`) to self-assign/grant/revoke Superadmin and toggle `is_superadmin`; (3) Zero `tenant_id` / organization-level isolation across schema and caches; (4) `account_members` and `user_roles` queries omit `.is('removed_at', null)`, leaving revoked access active |
| **P1 — High** | 5 | (1) All 5 `.js` services default to `createAdminSupabaseClient()` (service-role key bypassing RLS) with no internal auth checks; (2) `proxy.ts` checks only `sb-*` cookie presence and does not set CSP (despite comment); (3) `next.config.ts` sets `typescript.ignoreBuildErrors: true` and ships `'unsafe-eval' 'unsafe-inline'` in production CSP; (4) Escrow feature is unimplemented (`501` API stubs + `TODO` UI handlers + missing Go service); (5) Zero financial, estimates, SOW, ERQ, or AI permissions in `lib/permissions.ts` |
| **P2 — Medium** | 4 | (1) Global in-memory `permissionCache` lacks `tenant_id` scoping and cross-instance invalidation; (2) Schema drift between `supabase/schema.sql` and `.js` services (`workflow_nodes`, `workflow_active_steps`); (3) Cookie header previews logged in `lib/server-guards.ts`; (4) No `__tests__/` directory exists in the baseline repo despite Vitest being configured |

---

## 2. Stack & Configuration Audit

### 2.1 `package.json`
- **Framework:** `next: 16.3.1`, `react: ^19.2.7`, `react-dom: ^19.2.7`, `typescript: ^5`.
- **Data & Auth:** `@supabase/ssr: ^0.7.0`, `@supabase/supabase-js: ^2.75.0`.
- **Rate Limiting:** `@upstash/ratelimit: ^2.0.7`, `@upstash/redis: ^1.35.6`.
- **Validation & UI:** `zod: ^4.1.12`, Radix UI primitives, `tailwindcss: ^3.4.17`, `recharts: ^3.2.1`, `framer-motion: ^12.23.26`, `sonner: ^2.0.7`, `swr: ^2.3.6`.
- **Tooling:** `vitest: ^3.1.0`, `@playwright/test: ^1.57.0`, `eslint: ^9`, `eslint-plugin-unused-imports: ^4.4.1`, `prettier: ^3.8.3`, `tsx: ^4.21.0`.
- **Scripts:** `dev` runs `next dev` (Turbopack), `build` runs `next build --webpack` (`output: 'standalone'`), `test` runs `vitest run`.
- **Missing baseline test suite:** No `__tests__/` directory exists on disk at audit time.

### 2.2 `next.config.ts`
- **Lines 122-124:** `typescript: { ignoreBuildErrors: true }` masks compile-time type errors during `npm run build`.
- **Line 157 (production CSP):**
  - `script-src 'self' 'unsafe-eval' 'unsafe-inline'` weakens XSS mitigation significantly.
  - `style-src 'self' 'unsafe-inline'` permits inline style injection.
  - `connect-src` includes `https://*.onrender.com` alongside `https://*.supabase.co` and `wss://*.supabase.co`.
- **Good defaults present:** `output: 'standalone'`, `poweredByHeader: false`, `reactStrictMode: true`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`.

### 2.3 `proxy.ts`
- **Lines 35-43 (`hasAuthCookies`):** Checks only `cookie.name.startsWith('sb-')` (cookie presence, **not** JWT signature, expiration, or session validity). Any client sending `Cookie: sb-fake=1` bypasses the redirect check in `proxy.ts`.
- **Lines 54-60:** Applies `applyRateLimit(req)` to `/api/*` routes.
- **Lines 65-73:** Sets `X-Frame-Options`, `X-Content-Type-Options`, `X-XSS-Protection`, `Referrer-Policy`, and `Strict-Transport-Security` (in production). **Comment on line 9 claims CSP is set here, but no `Content-Security-Policy` header is set in `proxy.ts`** (CSP lives only in `next.config.ts`).
- **Lines 76-81:** Skips auth redirect on public routes, `/_next`, and all `/api/*` routes (so every API Route Handler is solely responsible for authenticating and authorizing callers).
- **Line 49:** Unconditionally redirects `/` to `/login`.

### 2.4 `README.md`
- Frames the repo as a **Kontrora — Staff Engineer Assignment (Revenue & Billing)** requiring account-scoped **Estimates** (schema + minor units + optional project link, `draft -> sent -> accepted | rejected` with no hard deletes, RBAC extension, API with `Idempotency-Key`, account-context UI, and documentation).
- No documentation of multi-tenancy, dual-rail escrow, AI runtime, compliance packs, or security architecture exists in the baseline `README.md`.

---

## 3. Database Schema & RLS Audit

Files inspected: `supabase/schema.sql` (993 lines), `supabase/escrows.sql` (32 lines), `supabase/seed-roles.sql` (31 lines).

### 3.1 Inventory
`supabase/schema.sql` defines **37 tables** (numbered 1–37):
`departments`, `roles`, `user_profiles`, `user_roles`, `accounts`, `account_members`, `account_kanban_configs`, `projects`, `project_assignments`, `project_stakeholders`, `project_updates`, `project_issues`, `milestones`, `tasks`, `task_week_allocations`, `time_entries`, `clock_sessions`, `user_availability`, `workflow_templates`, `workflow_nodes`, `workflow_connections`, `workflow_instances`, `workflow_history`, `workflow_active_steps`, `workflow_node_assignments`, `workflow_approvals`, `form_templates`, `form_responses`, `client_portal_invitations`, `client_feedback`, `setup_tokens`, `onboarding_state`, `user_invitations`, `pending_user_approvals`, `user_dashboard_preferences`, `newsletters`, `escrows`.

### 3.2 Critical RLS Vulnerability (P0)
Every table in `supabase/schema.sql` (and `supabase/escrows.sql`) runs `ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;` followed by:

```sql
CREATE POLICY "<table>_service_role_all" ON <table>
  USING (TRUE) WITH CHECK (TRUE);
```

- **Why this is broken:** In PostgreSQL, omitting `TO <role>` defaults the policy target to **`PUBLIC`** (which includes `anon` and `authenticated`, not just `service_role`).
- Even on `user_profiles`, the policy `user_profiles_read_own` (`FOR SELECT USING (auth.uid() = id)`) is OR-combined with the permissive `USING (TRUE)` policy, rendering it ineffective.
- **No table uses `FORCE ROW LEVEL SECURITY`**, so table owners bypass RLS.
- **No `tenant_id` / `organization_id` column** exists anywhere in `schema.sql`. Multi-tenancy is absent; only `accounts` (client companies) exist within a single global namespace.

### 3.3 `supabase/escrows.sql` & Table #37 (`escrows`)
- Columns: `id`, `project_id`, `client_id`, `contractor_id`, `total_milestones`, `milestones_approved`, `milestones_claimed`, `amount_per_milestone` (`BIGINT`), `status` (`CHECK (status IN ('pending', 'active', 'completed', 'cancelled'))`), `created_at`.
- **Good:** Uses `BIGINT` minor units and `CHECK` constraints (`milestones_approved <= total_milestones`, `milestones_claimed <= milestones_approved`).
- **Missing for ScopeLedger OS:** No `tenant_id`, no `currency`, no payment rail (`BD_PSO_TCSA` / `STRIPE_CONNECT`), no buyer/orchestration fee columns, no immutable `escrow_events` log, no `idempotency_key`, no dispute/refund states, no webhook tracking, no SOW/verification gate linkage.
- `supabase/escrows.sql` also lacks `TO service_role` on `"escrows_service_role_all"`.

### 3.4 `supabase/seed-roles.sql`
- Seeds 9 fixed-UUID demo roles using **non-RFC-4122 UUIDs** (e.g., `aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`, `10101010-1010-1010-1010-101010101010`). This requires permissive regex UUID validation in `lib/validation-schemas.ts` instead of strict `z.uuid()`.
- None of the seeded roles include financial, estimate, escrow, SOW, ERQ, or AI permissions.

### 3.5 Schema Drift Observed in `.js` Services
- `lib/workflow-service.js` (lines 130-143) inserts `position_x`, `position_y`, `form_template_id`, `settings`, and `requires_form` into `workflow_nodes`. None of those columns exist in `supabase/schema.sql` (lines 480-489), which defines only `id`, `workflow_template_id`, `label`, `node_type`, `entity_id`, `config`, `created_at`, `updated_at`.
- `lib/workflow-execution-service.js` (lines 62-77) queries `workflow_active_steps` for `status IN ('active', 'waiting')`, while `schema.sql` (line 567) restricts `status` to `CHECK (status IN ('active','completed','skipped'))`.

---

## 4. Auth & RBAC Library Audit (All 8 Files in `lib/`)

| File | Primary Responsibility | Verified Findings |
|---|---|---|
| `lib/permissions.ts` | `Permission` enum, `PermissionDefinitions`, `PermissionCategories` | Zero financial/estimates/escrow/SOW/ERQ/AI permissions. Contains 10 deprecated permissions and 2 unimplemented newsletter placeholders. Client portal approval relies on hardcoded `is_client` flag (comment line 101). |
| `lib/permission-checker.ts` | `checkPermissionHybrid`, `isSuperadmin`, `hasAccountAccess`, `isAssignedToProject`, `permissionCache` | **(P0)** `hasAccountAccess` (lines 197-202) queries `account_members` **without** `.is('removed_at', null)` — soft-deleted members keep access. **(P2)** `permissionCache` is a global in-memory `Map` (5 min TTL) keyed by `${userId}:${permission}:${contextStr}` with no `tenant_id` and no cross-worker invalidation. **(P2)** Comment on line 513 falsely states `VIEW_ALL_ACCOUNTS` bypasses context for `MANAGE_ACCOUNTS` (code only maps `VIEW_ALL_ACCOUNTS` under `VIEW_ACCOUNTS`). Falls back to client `createClientSupabase()` if `supabaseClient` is omitted. |
| `lib/server-guards.ts` | `requireAuthentication`, `requirePermission`, `withApiRoute`, `handleGuardError` | **(P0)** `requireAuthentication` (lines 166-177) fetches `user_roles!user_id(...)` **without** `.is('removed_at', null)` — soft-deleted roles remain effective. **(P2)** Calls both `getUser()` and `getSession()` (extra roundtrip). Logs `cookieHeaderPreview` (200-300 chars of raw cookies) in dev/error logs. `withApiRoute` instantiates two Supabase clients per request (one inside wrapper, one inside `requireAuthentication`). `handleGuardError` omits request trace IDs. |
| `lib/rbac.ts` | Wrapper & legacy compatibility helpers (`userHasProjectAccess`, `isAdminLevel`, etc.) | Properly delegates to `permission-checker.ts` and warns on deprecated role-name helpers (`hasRole`, `hasAnyRole`, `hasAllRoles`). Cleanest module in the auth group. |
| `lib/access-control-server.ts` | Server-side helpers (`hasAccountAccessServer`, `isAssignedToProjectServer`, workflow/form checks) | **(P0)** `hasAccountAccessServer` (lines 118-123) queries `account_members` **without** `.is('removed_at', null)`. `verifyFormResponseAccess` comment claims `MANAGE_WORKFLOWS` grants access, but implementation denies everyone except `submitted_by` when unlinked. |
| `lib/auth-server.ts` | Server Component helpers (`getCurrentUserServer`, `getCurrentUserProfileServer`) | **(P0)** `getCurrentUserProfileServer` (lines 51-71) fetches `user_roles` **without** `.is('removed_at', null)`. Uses `createServerSupabase()` (`next/headers`), appropriate for Server Components only. |
| `lib/permission-utils.ts` | Synchronous UI helpers (`computeUserPermissions`, `hasPermissionSync`) | Pure in-memory evaluation from loaded `userProfile.user_roles`. Safe only for UX visibility gating; **must never be relied on for server authorization**. |
| `lib/superadmin-utils.ts` | Superadmin setup/testing utilities | **(P0 Critical)** Uses browser/anon `createClientSupabase()` to directly insert into `departments`, `roles`, `user_roles`, and update `user_profiles.is_superadmin = true/false` for self (`assignSuperadminRole`) or any email (`assignSuperadminRoleByEmail`, `removeSuperadminRoleByEmail`). Combined with open `USING (TRUE)` RLS policies, this enables arbitrary privilege escalation. |

Additional finding from `lib/supabase-server.ts` (read to verify client construction):
- `getUserProfileFromRequest` (lines 213-232) also queries `user_roles` **without** `.is('removed_at', null)`.
- `createApiSupabaseClient` no-ops `set()`/`remove()` on cookies, so rotated Supabase session cookies cannot persist from API Route Handlers.

---

## 5. Legacy `.js` Services Audit (All 5 in `lib/`)

All 5 files use CommonJS (`require` / `module.exports`) and instantiate `createAdminSupabaseClient()` (`SUPABASE_SERVICE_ROLE_KEY`), **bypassing PostgreSQL RLS completely**.

| File | RLS Bypass | Auth / Validation Gaps |
|---|---|---|
| `lib/client-portal-service.js` | Defaults to `createAdminSupabaseClient()` when `supabaseClient` is omitted (lines 9-14). | `clientApproveProject` / `clientRejectProject` verify `project.account_id === client_account_id`, but do **not** verify that `current_node_id` is a client approval node or assigned to the caller. Multi-table writes (`workflow_history`, `workflow_instances`, `workflow_active_steps`) are non-atomic (no DB transaction). |
| `lib/form-service.js` | Always uses `createAdminSupabaseClient()` (lines 8-12). | Zero caller authorization or account/project ownership checks inside `submitFormResponse`, `getFormResponseById`, or `getFormResponseByHistoryId`. |
| `lib/role-management-service.js` | Always uses `createAdminSupabaseClient()` (lines 9-13). | `updateRole` blocks renaming/moving system roles, but **allows modifying `permissions` on system roles** (including `Superadmin`). Does not invalidate `permissionCache` after updates. |
| `lib/workflow-execution-service.js` | Defaults to `createAdminSupabaseClient()` (lines 8-13). | Queries `'waiting'` status missing from `schema.sql` CHECK constraint. Non-atomic multi-step transitions. |
| `lib/workflow-service.js` | Defaults to `createAdminSupabaseClient()` (lines 8-13). | Inserts 5 columns into `workflow_nodes` not present in `schema.sql`. Non-atomic delete/update operations. |

---

## 6. Escrow Feature Baseline (`components/project-escrow.tsx` & API Route)

### 6.1 `app/api/projects/[projectId]/escrow/route.js`
- Both `GET` and `POST` handlers return **`501 Not implemented`**.
- References `process.env.GO_ESCROW_SERVICE_URL || 'http://localhost:4001'` — **no Go escrow service exists in this repository**.
- Guards both routes with `Permission.MANAGE_PROJECTS` instead of a dedicated financial/escrow permission.
- `POST` reads `totalMilestones`, `amountPerMilestone`, `contractorId` without Zod validation or `Idempotency-Key` enforcement.

### 6.2 `components/project-escrow.tsx`
- All three mutation handlers are unimplemented stubs:
  - `handleCreateEscrow` — `// TODO`
  - `handleApproveMilestone` — `// TODO`
  - `handleClaimMilestone` — `// TODO`
- **BOLA / Identity-Spoofing Design Flaw:** Comments instruct sending `{ callerId: currentUserId }` in the POST body for approve/claim endpoints. Server routes **must** derive the actor strictly from the verified session, never from request body fields.
- **Type Drift:** `EscrowState.status` is `'active' | 'completed' | 'cancelled'`, omitting `'pending'` which is the DB default in `supabase/escrows.sql`.
- **Hardcoded Currency:** Renders `{(escrow.amount_per_milestone / 100).toFixed(2)} USD` with no currency field or integer formatter.
- **Accessibility / Strategic Friction:** Lacks confirmation dialogs, artifact evidence preview, bilingual support, and ARIA live-region status updates.

---

## 7. Prioritized Remediation Roadmap

1. **Immediate (P0):** Replace open `USING (TRUE)` RLS policies with role-scoped, `FORCE ROW LEVEL SECURITY`, fail-closed `tenant_id` policies (`0001_multi_tenant_core_rls_pgvector.sql`); remove or lock down client-callable `lib/superadmin-utils.ts`; add `.is('removed_at', null)` to every `account_members` and `user_roles` query.
2. **Short-term (P1):** Add financial/estimates/escrow/SOW/ERQ/AI permissions (`lib/permissions.ts`); introduce strict integer money arithmetic (`lib/money.ts`), tenant-scoped cache keys (`lib/tenant-cache.ts`), deterministic estimates & escrow state machines, and fail-closed API routes with `Idempotency-Key` + HMAC webhook verification; build Python AI runtime sidecar with deterministic release policy gate.
3. **Hardening (P2):** Remove `typescript.ignoreBuildErrors: true`; migrate to nonce-based CSP without `'unsafe-eval'`; reconcile schema drift in `workflow_nodes` / `workflow_active_steps`; replace `cookieHeaderPreview` logging with redacted trace IDs; convert legacy `.js` services to strict TypeScript using caller-scoped transactions.
