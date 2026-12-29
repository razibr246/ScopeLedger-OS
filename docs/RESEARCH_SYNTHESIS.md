# ScopeLedger OS — Research Synthesis & Architecture Improvements

This document synthesizes verified primary standards, CVEs, central-bank circulars, and HCI research across the five foundational pillars of **ScopeLedger OS** (built on **Next.js 16.3.1**, **React 19.2.7**, **PostgreSQL 18 + pgvector**, **Zod 4**, and **Tailwind CSS**). Each section translates research findings into concrete architectural, security, compliance, and UX upgrades that strictly surpass a baseline PDF blueprint.

---

## 1. Next.js 16 `proxy.ts` Security, Auth & Defense-in-Depth

### Verified Findings
- **CVE-2025-29927 (CVSS 9.1 Authorization Bypass):** Attackers could spoof the internal `x-middleware-subrequest` header to bypass middleware-only auth checks completely ([NVD](https://nvd.nist.gov/vuln/detail/CVE-2025-29927), [CVE.org](https://www.cve.org/CVERecord?id=CVE-2025-29927), [Wiz](https://www.wiz.io/blog/nextjs-middleware-bypass-vulnerability), [ProjectDiscovery](https://projectdiscovery.io/blog/nextjs-middleware-authorization-bypass)).
- **`proxy.ts` Replaces `middleware.ts` in Next.js 16:** Next.js 16 formally renames `middleware.ts` to `proxy.ts` and runs it on the **Node.js runtime by default** (declaring `export const runtime` throws a build error; `skipMiddlewareUrlNormalize` is renamed to `skipProxyUrlNormalize`) ([Next.js Docs](https://nextjs.org/docs/app/api-reference/file-conventions/proxy), [Next.js Blog](https://nextjs.org/blog/next-16)). The rename reinforces that this layer is strictly a lightweight request-shaping boundary—not an authorization engine ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Next_JS_Security_Cheat_Sheet.html)).
- **Data Access Layer (DAL) Pattern:** Next.js official authentication guidance mandates placing all session verification, permission checks, and DB queries behind a `server-only` Data Access Layer wrapped in React `cache()` for per-request deduplication ([Next.js Authentication Guide](https://nextjs.org/docs/app/guides/authentication)).

### Codebase Audit Note (`proxy.ts`)
Our repository's [`proxy.ts`](../proxy.ts) already correctly checks only for `sb-*` cookie presence and defers full authentication/RBAC to pages and route handlers. However, it should be hardened further against header spoofing and self-hosted `output: standalone` edge cases.

### Improvements Strictly Beyond the PDF Blueprint
1. **3-Tier Defense-in-Depth (Zero Trust in `proxy.ts`):**
   - **Tier 1 (`proxy.ts` + Reverse Proxy):** Rate limiting, CSP/HSTS headers, optimistic login redirects, and stripping any untrusted inbound `x-middleware-subrequest` header at the CDN/reverse-proxy layer for standalone deployments.
   - **Tier 2 (Route Handlers & Server Actions):** Always pass `request` to `requireAuthentication(request)` (never rely solely on implicit `cookies()` in route handlers), validate every payload with Zod 4 (`uuidSchema`, `dateOnlySchema`), and enforce `Permission` + `hasAccountAccessServer()`.
   - **Tier 3 (`server-only` DAL + DB RLS):** Every money-touching query runs through `import 'server-only'` DAL modules projecting explicit DTO fields (no raw `SELECT *` leaking PII or cross-tenant keys).
2. **Per-Request Trace Correlation:** Attach a validated request ID (`x-request-id`) in `proxy.ts` and propagate it into structured JSON error envelopes and `audit_logs` across Next.js and Python FastAPI (`services/ai-runtime/`).
3. **Immutable Estimate & Financial Guards:** Enforce `405 Method Not Allowed` on `DELETE` for estimates and require `Idempotency-Key` headers on creation—never treating UI button omission as a security control.

---

## 2. PostgreSQL `pgvector` Iterative HNSW Scans + RRF + `FORCE RLS` with PgBouncer

### Verified Findings
- **pgvector 0.8+ Iterative Index Scans:** Historically, filtered HNSW queries (`WHERE tenant_id = ... ORDER BY embedding <=> $1 LIMIT k`) suffered from post-filtering recall collapse, returning fewer than `k` rows or zero rows when filters were selective. **pgvector 0.8.0** solves this with `hnsw.iterative_scan` (`relaxed_order` or `strict_order`) and `hnsw.max_scan_tuples` ([PostgreSQL News: pgvector 0.8.0](https://www.postgresql.org/about/news/pgvector-080-released-2952/), [Crunchy Data](https://www.crunchydata.com/blog/pgvector-0-8-0-and-iterative-index-scans), [AWS Database Blog](https://aws.amazon.com/blogs/database/supercharge-vector-search-performance-and-relevance-with-pgvector-0-8-0-on-amazon-rds/)).
- **Hybrid Search via Reciprocal Rank Fusion (RRF):** Pure semantic search misses exact SOW clause numbers, currency codes, and identifiers; pure `tsvector` misses paraphrased scope creep. Combining both legs with `FULL OUTER JOIN` and RRF (`1.0 / (60 + rank)`) captures both exact lexical citations and semantic intent ([Tiger Data / Timescale](https://www.tigerdata.com/blog/combining-semantic-and-keyword-search-with-hybrid-search-and-rrf)).
- **PgBouncer Transaction Pooling + `FORCE RLS`:** In `pool_mode = transaction`, session-level `SET app.tenant_id = ...` **leaks tenant context across pooled clients** because PgBouncer does not run `DISCARD ALL` between transactions. Safe multi-tenancy requires:
  1. A restricted runtime role (`NOSUPERUSER NOBYPASSRLS`) that does **not** own the tables.
  2. `ALTER TABLE ... ENABLE ROW LEVEL SECURITY; ALTER TABLE ... FORCE ROW LEVEL SECURITY;` on every tenant table.
  3. Null-safe, fail-closed predicates: `tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid`.
  4. Executing **`SET LOCAL`** (or `set_config(..., true)`) strictly inside an explicit `BEGIN ... COMMIT` block.
  5. Disabling incompatible client-side prepared-statement caches or using simple/transaction-safe protocols ([Now-Next Engineering](https://now-next.nl/blog/pgbouncer-transaction-pooling-rls-leak), [Encore Docs](https://encore.dev/docs/ts/develop/databases/row-level-security), [Skycloak](https://skycloak.io/blog/postgresql-row-level-security-best-practices/)).

### Improvements Strictly Beyond the PDF Blueprint
1. **Materialized CTE + Iterative HNSW Hybrid Query:** Wrap the filtered vector leg with `SET LOCAL hnsw.iterative_scan = 'relaxed_order'; SET LOCAL hnsw.max_scan_tuples = 20000;` and `AS MATERIALIZED` so exact RRF ranking stays deterministic while preventing tenant-filter recall collapse.
2. **Fail-Closed Zero-Row Default:** If any code path forgets `SET LOCAL`, `NULLIF(current_setting(...), '')::uuid` evaluates to `NULL`, returning **0 rows** rather than throwing an unhandled cast error or leaking another tenant's records.
3. **Tenant-Leading Composite Keys & FK Integrity:** Every child table (line items, SOW clauses, acceptance criteria, escrow events) uses `(tenant_id, id)` composite primary/foreign keys so a cross-tenant reference is **mathematically impossible** even if an application bug slips past API validation.
4. **Scoped Cache Namespacing:** Mirror DB RLS in Redis via `tenantKey(tenantId, namespace, id)` throwing loudly if `tenantId` is blank/missing, preventing cross-tenant cache poisoning.

---

## 3. Stripe Connect Separate Charges & Transfers + Bangladesh Bank PSD Circular No. 10 & FEPD-1 50% ERQ

### Verified Findings
- **Stripe Connect Separate Charges & Transfers:** Decouples platform charge collection (`PaymentIntent`) from vendor payouts (`Transfer`). Uses `transfer_group` purely as a logical reconciliation label (it does not move money automatically) and `source_transaction` to tie each `Transfer` to the originating `Charge` so funds cannot transfer before settlement ([Stripe Docs: Separate Charges and Transfers](https://docs.stripe.com/connect/separate-charges-and-transfers), [Stripe Docs: Transfer Group](https://docs.stripe.com/connect/charges-transfers#transfer-group)).
- **Webhook Idempotency & Signature Safety:** Because Stripe retries webhooks on timeouts and delivers at-least-once, handlers must verify signatures, persist `event.id` under a `UNIQUE` constraint before side effects, track `transfers_initiated` / `transfers_completed` per `transfer_group`, and wrap local state transitions in an atomic DB transaction to eliminate double payouts.
- **Bangladesh Bank PSD Circular No. 10 (September 26, 2023):** Under the *Guidelines for Merchant Acquiring and Escrow Services, 2023* (governing local TCSA / PSO escrow rails), **acquiring institutions, PSOs, PSPs, MFS providers, and banks are strictly prohibited from charging any service charge, fee, or cost to the buyer/consumer** for using escrow. On cancellation or non-delivery, the full amount must be refunded through the original channel with zero deductions ([Bangladesh Bank PSD Circular No. 10](https://www.bb.org.bd/mediaroom/circulars/psd/sep262023psd10e.pdf), [Bangladesh Bank FAQ/Guidelines](https://www.bb.org.bd/en/index.php)).
- **Bangladesh Bank FEPD-1 ERQ 50% Quota (IT/Software Exports):** Under Bangladesh Bank's foreign exchange framework—consolidated under **FEPD-1 Circular No. 26 (July 30, 2026)**, superseding **FE Circular No. 31 (2025)**—exporters of software, data entry/processing, and ICT-enabled services (including freelancers/ITES) may retain **up to 50% of net repatriated export earnings** in an Exporters' Retention Quota (ERQ) USD account (versus 30% for general non-physical service exporters). Retained funds may be used without prior Bangladesh Bank approval for SaaS subscriptions, cloud hosting, marketing, hardware/software imports, and international debit/prepaid card expenses; the remaining ≥50% is encashed into BDT ([Bangladesh Bank FEPD-1](https://www.bb.org.bd/mediaroom/circulars/fepd/), [Elevate Pay ERQ Guide](https://www.elevatepay.co/blog/bangladesh-erq-account-guide)).

> [!IMPORTANT]
> **Regulatory Citation Discrepancy Flagged:** Our internal engineering brief references "July 2026 FEPD-1 Circular No. 22", whereas Bangladesh Bank's publicly indexed circular search cites **FEPD-1 Circular No. 26 (issued July 30, 2026)** superseding FE Circular No. 31 (2025). Before production bank submission with an Authorized Dealer (AD) bank, confirm the exact circular number in the official Bangladesh Bank Gazette PDF and store the circular reference as a versioned config parameter inside `erq_pack.py` rather than hard-coding it.

### Improvements Strictly Beyond the PDF Blueprint
1. **Dual-Layer Zero-Buyer-Fee Enforcement:** Enforce `buyer_fee_cents = 0` for `BD_PSO_TCSA` at **both** the TypeScript state machine (`lib/escrow-state-machine.ts`) **and** the PostgreSQL `CHECK` constraint (`0004_dual_rail_escrow_and_erq.sql`)—making illegal buyer fees unrepresentable at the storage layer.
2. **Webhook Signature Verification with Constant-Time Comparison:** Verify raw-body HMAC-SHA256 signatures using `crypto.timingSafeEqual` (returning `401` on missing/invalid signatures), plus atomic `event_id` deduplication backed by an append-only `escrow_events` table.
3. **Integer Minor-Unit Arithmetic Everywhere:** Never use IEEE-754 floats for fee caps (`0.5%` capped at `$150.00` = `15000` cents), ERQ `50/50` USD/BDT splits (assigning odd-cent remainders deterministically), or BDT escrow triggers (`>= 5000 BDT` = `500000` poisha).
4. **Tamper-Evident ERQ Export Proof Pack:** Generate a canonical JSON manifest with a deterministic **SHA-256 hash** linking invoice, SOW, acceptance timestamp, AD bank FX rate, and split amounts for one-click audit readiness.

---

## 4. WCAG 2.2 AA Compliance + Noto Sans Bengali Typography & Screen Readers

### Verified Findings
- **WCAG 2.2 SC 2.5.8 — Target Size (Minimum, Level AA):** Interactive pointer targets must be at least **24×24 CSS pixels** (or maintain sufficient spacing so a 24 px circle does not overlap adjacent targets). Inline prose links are exempt; standalone icon buttons and Bengali-labeled action chips must expand their hit box via padding ([W3C Understanding SC 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)).
- **WCAG 2.2 SC 2.4.11 — Focus Not Obscured (Minimum, Level AA):** Keyboard-focused controls must never be completely hidden by sticky headers, footers, or floating drawers—mitigated via `scroll-padding-top` / `scroll-margin-top` ([W3C Understanding SC 2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)).
- **Contrast Ratios (AA):** Normal text requires **≥ 4.5:1** contrast; UI component boundaries and focus outlines require **≥ 3:1** ([WebAIM Contrast](https://webaim.org/resources/contrastchecker/)).
- **Noto Sans Bengali Metrics & Unicode Hygiene:**
  - Bengali conjuncts and vowel modifiers (*karas*) sit densely around a lower headline (*matra*, ~`0.62em`), making Bengali look optically smaller than Latin at the same `px` size. Body text should be **≥ 16px (`1rem`)** with **`line-height: 1.5–1.6`** so stacked glyphs never clip or collide ([Bengali Web Typography Notes](https://maniruzzamanjubayer.com/)).
  - Never use fixed pixel container heights that break **WCAG 1.4.12 Text Spacing** (1.5× line height, 2× paragraph spacing, 0.12× letter spacing, 0.16× word spacing) ([W3C SC 1.4.12](https://www.w3.org/WAI/WCAG21/Understanding/text-spacing.html)).
  - Strictly use Unicode-normalized (**NFC**) Noto Sans Bengali (never legacy Bijoy ASCII-mapped fonts) and toggle `<html lang="en">` ↔ `<html lang="bn">` (and `lang="bn"` on inline Bengali fragments) so screen readers synthesize natural Bangla speech instead of phonetically mangled English.

### Improvements Strictly Beyond the PDF Blueprint
1. **Tri-Font Semantic Stack:** `Inter` (Latin UI), `Noto Sans Bengali` (Bangla UI with `line-height: 1.55+`), and `JetBrains Mono` with `font-variant-numeric: tabular-nums` for every currency amount, fee cap, ERQ split, and SHA-256 hash—preventing column jitter.
2. **Dynamic `lang` Attribute Switching:** Our `EN / বাংলা` toggle updates document/subtree `lang` attributes immediately for NVDA/VoiceOver/TalkBack pronunciation fidelity.
3. **44×44px Preferred Touch Targets & `scroll-padding-top`:** Exceed WCAG 2.2 AA's 24×24px floor with generous padding on mobile (`390×844`) and ensure sticky command bars never obscure focused inputs or Release buttons.
4. **Accessible Verification Modals & Icon Controls:** Mandatory `aria-label` on every icon-only button, visible `<label htmlFor=...>` on every form control, and live-region announcements (`aria-live="polite"`) when the deterministic policy gate unlocks or blocks Release.

---

## 5. Strategic-Friction HITL UX to Defeat Blind AI Approvals

### Verified Findings
- **Automation Bias & Overreliance:** Classic HCI research by **Buçinca, Malaya, and Gajos (Harvard, ACM CHI 2021)** demonstrated that standard Explainable AI (XAI) passively showing an answer + rationale **fails to prevent blind overreliance** because users treat the presence of a fluent explanation as a System 1 heuristic shortcut for correctness ([Buçinca et al., CHI 2021](https://www.eecs.harvard.edu/~kgajos/papers/2021/bucinca21trust.pdf)).
- **Cognitive Forcing Functions (CFFs):** Deliberately introducing calibrated "speed bumps" that shift users from fast System 1 rubber-stamping to analytical System 2 review significantly reduces acceptance of wrong AI recommendations ([Emergent Mind: CFFs](https://www.emergentmind.com/topics/cognitive-forcing-functions), [arXiv: Scaffolded Cognitive Friction](https://arxiv.org/)).
- **Calibration Trade-Off:** CFFs receive lower subjective "ease" scores than one-click buttons; applying them everywhere causes verification burnout. Best practice matches friction intensity strictly to **financial/compliance risk** (low friction for drafting a Change Order; high friction for releasing escrowed funds or overriding a `FAIL` criterion).

### Improvements Strictly Beyond the PDF Blueprint
1. **Evidence Diff Sheet (Not a One-Click Approve Modal):** Displays verbatim SOW clause quotes side-by-side with quoted deliverable evidence, PASS/PARTIAL/FAIL pills, and expandable citations—removing private chain-of-thought clutter.
2. **Mandatory Discrepancy Acknowledgment Checkboxes:** The **Release Escrow** CTA remains disabled until (a) the deterministic policy gate passes (all locked criteria present, every `MUST = 1.0`, weighted score `≥ 80.0`) **and** (b) the reviewer explicitly checks off every `PARTIAL` or flagged discrepancy.
3. **Fail-Closed Deterministic Gate Separated from LLM Calls:** Neither the TypeScript gate (`lib/release-policy-gate.ts`) nor the Python gate (`services/ai-runtime/app/policy/release_gate.py`) invokes an LLM or holds payment credentials. Missing/malformed/prompt-injected verdicts strictly default to `0.0` (FAIL).
4. **Always-Reachable Escape Hatches:** `Cancel`, `Request Revision`, and `Open Dispute` buttons remain unblocked at every step, preserving human agency and eliminating dark-pattern pressure toward premature payout.

---

## Top 5 Summary: Why This Architecture Beats the Baseline Blueprint

| # | Pillar | Baseline PDF Blueprint | ScopeLedger OS Upgrade |
|---|--------|------------------------|------------------------|
| 1 | **Web Security** | Cookie-based middleware auth check | Next.js 16 `proxy.ts` (Node.js) + CVE-2025-29927 hardened 3-tier Defense-in-Depth (`server-only` DAL + route RBAC + `FORCE RLS`) |
| 2 | **Multi-Tenant RAG** | Basic pgvector similarity + `WHERE tenant_id` | pgvector 0.8 `hnsw.iterative_scan` + `MATERIALIZED` RRF hybrid search + `FORCE RLS` with fail-closed `SET LOCAL` under PgBouncer transaction pooling |
| 3 | **Escrow & Regulatory** | Conceptual Stripe + Bangladesh ERQ mention | Idempotent `transfer_group` webhooks with `timingSafeEqual` HMAC + DB-enforced `buyer_fee_cents = 0` (`BD_PSO_TCSA` / PSD Circular No. 10) + integer 50/50 ERQ SHA-256 Proof Pack (flagged FEPD-1 Cir. 22 vs 26 verification) |
| 4 | **Bilingual Accessibility** | English-first responsive dashboard | WCAG 2.2 AA (`≥ 4.5:1`, 24px+ / 44px targets, `scroll-padding-top`) + Unicode NFC `Noto Sans Bengali` (`≥ 16px`, `line-height: 1.55+`) + dynamic `lang="bn"` screen-reader switching + `tabular-nums` |
| 5 | **AI Safety UX** | Standard AI summary with "Approve" button | Buçinca-style **Strategic-Friction HITL Evidence Diff Sheet** with mandatory discrepancy checkboxes + deterministic fail-closed policy gate isolated from LLM & payment tools |
