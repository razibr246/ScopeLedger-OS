# AGENTS.md

Project guide for **Kontrora** (`ScopeLedger OS`), a Professional Services Automation (PSA) platform built with **Next.js 16 (App Router)**, **React 19**, **TypeScript 5**, **Tailwind CSS 3**, **Supabase**, **Zod 4**, and **Vitest 3**.

## Quick Reference

- **Runtime**: Node.js `20.9+`
- **Setup**:
  1. `npm install`
  2. `cp .env.local.template .env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`
  3. Apply `supabase/schema.sql`, then `supabase/seed-roles.sql` in Supabase SQL Editor (note: `supabase/escrows.sql` exists for older DBs missing `escrows`)
  4. `npm run seed:users`
  5. `npm run dev` → `http://localhost:3000` (redirects `/` → `/login`)
- **Commands**:
  - `npm run dev` — Next.js dev server (Turbopack)
  - `npm run build` — Production build (`next build --webpack`, `output: 'standalone'`)
  - `npm run lint` / `npm run lint:fix` — ESLint (`unused-imports/no-unused-imports` is an **error**)
  - `npm run format` / `npm run format:check` — Prettier (with `prettier-plugin-tailwindcss`)
  - `npm run test` — `vitest run` (`__tests__/**/*.test.{ts,tsx}`)
  - `npx tsc --noEmit` — Type-check (note: `next.config.ts` sets `typescript.ignoreBuildErrors: true`)

## Project Structure

- `app/` — Next.js App Router pages and API route handlers (`app/api/*`)
  - Account UI: `app/accounts/`, `app/accounts/[accountId]/`
  - Account API: `app/api/accounts/route.js`, `app/api/accounts/[accountId]/route.js`, `members/`, `client-feedback/`, `client-invites/`, `invite-client/`, `kanban-config/`
- `components/` — Shared UI components (Radix UI + Tailwind + Lucide icons + Sonner toasts)
- `lib/` — Core server/client utilities (mix of `.ts` and legacy `.js`)
  - `supabase.ts` — Browser client
  - `supabase-server.ts` — `createServerSupabase()` (Server Components) and `createApiSupabaseClient(request)` (API Route Handlers)
  - `auth-server.ts` — Server-side auth/profile helpers
  - `permissions.ts` — `Permission` enum and `PermissionDefinitions`
  - `permission-checker.ts` — `checkPermissionHybrid()`, `isSuperadmin()`
  - `server-guards.ts` — `requireAuthentication(request?)`, `requirePermission(...)`, `AuthenticationError`, `PermissionError`, `ForbiddenError`
  - `access-control-server.ts` — `hasAccountAccessServer()`, `isAssignedToProjectServer()`
  - `validation-schemas.ts` — Centralized Zod 4 schemas and `validateRequestBody` / `validateQueryParams`
  - `rate-limit.ts` — Upstash Redis rate limiting (no-op if Redis env vars are unset)
  - `api-demo-guard.ts` — Demo-mode write guard (`NEXT_PUBLIC_DEMO_MODE`)
  - `debug-logger.ts` — Structured `logger`
- `supabase/` — `schema.sql` (37 tables), `seed-roles.sql` (fixed demo role UUIDs), `escrows.sql`
- `scripts/` — `create-seed-users.ts`, `setup-env.cjs`
- `proxy.ts` — Redirects `/` → `/login`, rate limits `/api/*`, adds security headers, checks `sb-*` cookie presence only (not validity)

## Key Conventions & Gotchas

- **API Route Auth**: Always pass `request` to `requireAuthentication(request)` (or use `createApiSupabaseClient(request)`). Do **not** rely on `cookies()` from `next/headers` in Route Handlers.
- **Custom Auth Cookie**: Supabase SSR uses cookie name `sb-Kontrora-auth`.
- **RBAC & Tenancy**: `Superadmin` (`hierarchy_level: 100`) bypasses all permission checks. Check permissions via `Permission` enum + `requirePermission` / `checkPermissionHybrid`, and enforce account boundaries on every route (e.g., `hasAccountAccessServer()` or explicit `account_id` scoping + RLS).
- **UUID Validation**: Use `uuidSchema` / `optionalUuidSchema` from `lib/validation-schemas.ts` (permissive regex) rather than `z.uuid()`, because seed/demo roles and users use non-RFC-4122 UUIDs (e.g. `aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`).
- **Dates**: Use `dateOnlySchema` (`YYYY-MM-DD`) for date inputs and `dateSchema` for ISO datetimes.
- **Imports**: Unused imports fail `npm run lint`. Path alias `@/*` maps to repo root.
- **Security Headers / CSP**: Configured in both `next.config.ts` and `proxy.ts`.

## Assignment Scope (from README.md)

Implement **Estimates** scoped to accounts end-to-end:
1. **Schema**: Estimates + line items — account-bound, amounts in minor units, optional project link.
2. **Lifecycle**: `draft → sent → accepted | rejected`; no hard deletes.
3. **RBAC**: Extend `Permission` enum for financial data; enforce account boundaries on every route.
4. **API**: Server-side list/filter, create with `Idempotency-Key`, get by id.
5. **UI**: Under account context (`app/accounts/[accountId]`) — list, create draft, line-item editor.
6. **Docs**: Update `README.md` with architecture decisions, security/tenancy review, how to run tests, and next steps.
