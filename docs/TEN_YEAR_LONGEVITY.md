# ScopeLedger OS — 10-Year Longevity & Resilience Blueprint (2026–2036)

This document defines the architectural commitments that keep **ScopeLedger OS** operable, auditable, and migratable for a full 10-year horizon—without trapping data inside fragile frameworks or proprietary SaaS vendors.

## 1. Data Durability & Zero Vendor Lock-In
- **Standard PostgreSQL First**: Core multi-tenant tables, `FORCE ROW LEVEL SECURITY`, integer `BIGINT` minor-unit ledgers, and append-only audit triggers live in plain versioned SQL migrations (`database/migrations/`). Moving from Supabase to self-hosted Postgres, RDS, or Cloud SQL requires only `pg_dump` / `pg_restore` and standard `DATABASE_URL`.
- **No Hard Deletes on Financial Records**: Estimates, line items, and escrow events use immutable lifecycle transitions (`draft → sent → accepted | rejected`). A decade of tax, dispute, and audit history remains cryptographically reconstructable.
- **Portable Minor-Unit Accounting**: Monetary amounts are stored strictly as integer minor units (`cents` / `paisa`) with explicit ISO-4217 currency codes—eliminating floating-point drift across 10 years of FX changes and rounding audits.

## 2. Regulatory & Payment-Rail Adaptability
- **Policy-as-Data (`BB_ERQ_CIRCULAR_REF`)**: Bangladesh Bank ERQ retention percentages (currently 50% USD / 50% BDT) and circular citations are parameterized rather than hard-coded in business logic. Future circulars can be adopted with versioned config rows while preserving historical snapshots.
- **Rail Adapter Pattern**: `BD_PSO_TCSA` (local non-custodial TCSA, `$0` buyer fee) and `STRIPE_CONNECT` (global split payouts) sit behind a single fee/state-machine contract (`lib/escrow-state-machine.ts` & `lib/money.ts`). Adding future rails (e.g., FedNow, SEPA Instant, CBDC/RTGS) requires adding an adapter, never rewriting ledgers.
- **Verifiable Export Bundles**: Every ERQ proof-pack exports canonical JSON with a deterministic `SHA-256` digest so 2026 records remain verifiable in 2036 even if the app UI is replaced.

## 3. AI Model Independence
- **Decoupled Python AI Runtime (`services/ai-runtime/`)**: Prompt packages live as versioned YAML (`ai/prompts/<agent>/v1/prompt.yaml`) behind a tiered router with circuit-breaker failover. Swapping frontier models over the next decade does not alter core Next.js or database code.
- **Deterministic Fail-Closed Policy Gate**: Release authorization (`lib/release-policy-gate.ts` / `release_gate.py`) runs with zero LLM calls and zero network I/O. Even if an AI provider disappears or drifts, escrow payouts remain strictly safe.

## 4. Operational Longevity & CI Automation
- **Automated CI (`.github/workflows/ci.yml`)**: Every push and pull request runs:
  - TypeScript domain & security tests (`npx vitest run`)
  - Python AI runtime tests (`python3 -m unittest discover -s tests -v`)
  - Production build check (`npm run build`)
- **Minimal Runtime Surface**: Zero opaque binary dependencies; standard Node.js LTS + Python 3 + Docker Compose (`docker-compose.yml`) ensure any engineer can boot the full stack in 2036.

## 5. Multi-Year Roadmap (2026 → 2036)
| Horizon | Focus | Key Deliverable |
| :--- | :--- | :--- |
| **Year 1 (2026–2027)** | Production Foundation | Live `SUPABASE_SERVICE_ROLE_KEY`, Stripe Connect payouts, PDF exports, real-time notifications |
| **Years 2–3 (2027–2029)** | Scale & Automation | Full `pgvector` SOW-RAG, multi-currency FX hedging, automated dispute packets, SOC 2 Type II |
| **Years 4–6 (2029–2032)** | Regional Expansion | Additional settlement rails (SEPA, UPI, Faster Payments, RTGS), multi-jurisdiction tax packs |
| **Years 7–10 (2032–2036)** | Long-Term Stewardship | Periodic Postgres major upgrades, cryptographic ledger anchoring, zero-downtime key rotation |
