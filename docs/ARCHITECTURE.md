# ScopeLedger OS — Production Architecture

**Version:** 1.0  
**Last Updated:** 2026-12-29  
**Companion Docs:** [EXISTING_REPO_AUDIT.md](./EXISTING_REPO_AUDIT.md), [PRD.md](./PRD.md), [SECURITY_ARCHITECTURE.md](./SECURITY_ARCHITECTURE.md), [DECISIONS.md](./DECISIONS.md)

---

## 1. Architectural Overview

ScopeLedger OS adopts a **defense-in-depth, dual-runtime architecture**:
- **Web / BFF Layer (Next.js 16 App Router + TypeScript 5):** Handles authenticated UI rendering, account-scoped API route handlers, RBAC enforcement, Zod 4 validation, `Idempotency-Key` enforcement, HMAC webhook verification, and deterministic TypeScript domain logic.
- **AI Runtime Sidecar (`services/ai-runtime`, Python FastAPI + Pydantic AI):** Executes untrusted-data-delimited LLM workflows (Scope Guard, Deliverable Verification, Change Order drafting), provider-agnostic tiered routing with circuit breaking, **deterministic release policy gate**, and Bangladesh Bank July 2026 ERQ Proof Pack generation.
- **Data Plane (PostgreSQL 18 + `pgvector` + PgBouncer + Redis + MinIO):** Enforces fail-closed multi-tenancy via `FORCE ROW LEVEL SECURITY` using a restricted `app_rw` role (`NOSUPERUSER NOBYPASSRLS`), hybrid vector/lexical RRF retrieval, immutable financial/audit logs, and tenant-namespaced cache keys.

---

## 2. System Context & Deployment Diagram

```mermaid
flowchart TB
    subgraph Users["External Users"]
        Agency["Agency Team\n(AM / PM / Finance / Admin)"]
        Client["External Client\n(Buyer / Approver)"]
    end

    subgraph External["External Providers"]
        Stripe["Stripe Connect\n(Separate Charges & Transfers)"]
        BDPSO["BD PSO / TCSA Rail\n(PSD Circular No. 10)"]
        LLM["Provider-Agnostic LLM APIs\n(Tiered Router + Circuit Breaker)"]
    end

    subgraph Edge["Edge / Ingress"]
        Proxy["Next.js 16 proxy.ts\nRate Limit + Security Headers"]
    end

    subgraph App["Application Tier"]
        NextApp["Next.js 16 App Router\nUI + API Route Handlers"]
        AIRuntime["Python FastAPI Sidecar\nservices/ai-runtime"]
    end

    subgraph Data["Data & State Tier"]
        PgBouncer["PgBouncer\n(Transaction Pooling)"]
        PG["PostgreSQL 18 + pgvector\n(FORCE RLS, app_rw)"]
        Redis["Redis\n(Rate Limit + Tenant Cache)"]
        MinIO["MinIO / S3\n(Artifacts & Proof Packs)"]
    end

    Agency -->|HTTPS| Proxy
    Client -->|HTTPS| Proxy
    Proxy --> NextApp
    Stripe -->|Signed HMAC Webhook| Proxy
    BDPSO -->|Signed HMAC Webhook| Proxy

    NextApp -->|Internal mTLS/JWT| AIRuntime
    NextApp --> PgBouncer
    NextApp --> Redis
    NextApp --> MinIO
    NextApp -->|Outbound API| Stripe
    NextApp -->|Outbound API| BDPSO

    AIRuntime --> PgBouncer
    AIRuntime -->|Untrusted-data delimited| LLM
    PgBouncer --> PG
```

---

## 3. Component Architecture Diagram

```mermaid
flowchart LR
    subgraph NextUI["UI Layer (app/ & components/)"]
        AccountUI["app/accounts/[accountId]/\nEstimates List & Editor"]
        EscrowUI["components/project-escrow.tsx\nHITL Evidence & Release"]
    end

    subgraph NextAPI["API Route Handlers (app/api/)"]
        EstAPI["/accounts/[id]/estimates\nGET / POST (Idempotency-Key)"]
        EstIdAPI["/accounts/[id]/estimates/[estId]\nGET / PATCH / DELETE(405)"]
        EscrowEval["/escrow/evaluate\nPOST"]
        EscrowHook["/escrow/webhook\nPOST (HMAC timingSafeEqual)"]
        ScopeAPI["/scope-guard/check\nPOST"]
        ErqAPI["/compliance/erq-pack\nPOST"]
    end

    subgraph Domain["Core Domain (lib/)"]
        Money["money.ts\nBIGINT/int minor units"]
        Cache["tenant-cache.ts\ntenantKey()"]
        EstDom["estimates.ts\nLifecycle FSM"]
        EscDom["escrow-state-machine.ts\nRail & Transition FSM"]
        GateTS["release-policy-gate.ts\nDeterministic Gate (TS)"]
        RBAC["permissions.ts +\nserver-guards.ts"]
        Zod["validation-schemas.ts\nZod 4"]
    end

    subgraph AISidecar["services/ai-runtime/"]
        Router["llm/router.py\nTiered Router + Breaker"]
        ScopeGuard["agents/scope_guard.py\nClause Citations"]
        GatePY["policy/release_gate.py\nDeterministic Gate (PY)"]
        ErqPY["compliance/erq_pack.py\n50% ERQ + SHA-256"]
        Prompts["ai/prompts/*/v1/\nprompt.yaml"]
    end

    AccountUI --> EstAPI
    AccountUI --> EstIdAPI
    EscrowUI --> EscrowEval

    EstAPI --> RBAC & Zod & EstDom & Money
    EstIdAPI --> RBAC & Zod & EstDom
    EscrowEval --> RBAC & Zod & GateTS & EscDom
    EscrowHook --> EscDom & Money
    ScopeAPI --> RBAC & Zod & ScopeGuard
    ErqAPI --> RBAC & Zod & ErqPY

    ScopeGuard --> Router & Prompts
    EscrowEval -.->|Cross-check| GatePY
    NextAPI --> Cache
```

---

## 4. Core Entity-Relationship Diagram (Target Schema)

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ ACCOUNTS : "tenant_id"
    ORGANIZATIONS ||--o{ KNOWLEDGE_CHUNKS : "tenant_id"
    ORGANIZATIONS ||--o{ AUDIT_LOGS : "tenant_id"
    ORGANIZATIONS ||--o{ PROMPT_VERSIONS : "tenant_id"

    ACCOUNTS ||--o{ PROJECTS : "has"
    ACCOUNTS ||--o{ ESTIMATES : "owns"
    PROJECTS ||--o{ ESTIMATES : "optional link"
    ESTIMATES ||--o{ ESTIMATE_LINE_ITEMS : "contains"

    PROJECTS ||--o{ SOWS : "governed by"
    SOWS ||--o{ SOW_CLAUSES : "defines"
    SOW_CLAUSES ||--o{ ACCEPTANCE_CRITERIA : "locks"
    PROJECTS ||--o{ MILESTONES : "tracks"

    MILESTONES ||--o{ SUBMISSIONS : "receives"
    SUBMISSIONS ||--o{ VERIFICATION_REPORTS : "evaluated by"
    VERIFICATION_REPORTS ||--o{ APPROVAL_REQUESTS : "requires HITL"

    MILESTONES ||--|| ESCROW_LEDGERS : "funded via"
    ESCROW_LEDGERS ||--o{ ESCROW_EVENTS : "immutable log"
    ESCROW_LEDGERS ||--o{ EXPORT_PROOF_PACKS : "50pct ERQ"

    ORGANIZATIONS {
        uuid id PK
        text name
        text jurisdiction
    }
    ESTIMATES {
        uuid tenant_id PK
        uuid id PK
        uuid account_id FK
        uuid project_id FK
        text status "draft|sent|accepted|rejected"
        text currency
        bigint total_minor
        text idempotency_key UK
    }
    ESTIMATE_LINE_ITEMS {
        uuid tenant_id PK
        uuid id PK
        uuid estimate_id FK
        integer quantity
        bigint unit_price_minor
        bigint line_total_minor
    }
    ACCEPTANCE_CRITERIA {
        uuid tenant_id PK
        uuid id PK
        uuid clause_id FK
        text priority "MUST|OPTIONAL"
        boolean is_locked
    }
    ESCROW_LEDGERS {
        uuid tenant_id PK
        uuid id PK
        uuid milestone_id FK
        text rail "BD_PSO_TCSA|STRIPE_CONNECT"
        text state "UNFUNDED..RELEASED|DISPUTE_HOLD|REFUNDED"
        bigint amount_cents
        bigint buyer_fee_cents "CHECK 0 for BD_PSO_TCSA"
    }
    ESCROW_EVENTS {
        uuid tenant_id PK
        uuid id PK
        uuid escrow_ledger_id FK
        text event_type
        text idempotency_key UK
        timestamptz created_at
    }
    EXPORT_PROOF_PACKS {
        uuid tenant_id PK
        uuid id PK
        uuid escrow_ledger_id FK
        bigint usd_erq_cents "50%"
        bigint bdt_conv_paisa "50%"
        text sha256_manifest
    }
```

---

## 5. Key Sequence Diagram — Deliverable Verification & Escrow Release

```mermaid
sequenceDiagram
    autonumber
    actor Contractor
    actor Client
    participant NextAPI as Next.js API Route
    participant AI as Python AI Runtime
    participant Gate as Deterministic Release Gate
    participant DB as PostgreSQL 18 (FORCE RLS)
    participant Rail as Stripe Connect / BD PSO

    Contractor->>NextAPI: Submit deliverable evidence (artifact + notes)
    NextAPI->>DB: SET LOCAL app.current_tenant_id; INSERT submission
    NextAPI->>AI: Request verification (untrusted data delimited)
    AI->>AI: Evaluate locked criteria (PASS/PARTIAL/FAIL + citations)
    AI-->>NextAPI: Structured criteria verdicts + agent_run trace

    NextAPI->>Gate: evaluateReleasePolicy(lockedCriteria, verdicts)
    Note over Gate: Pure deterministic code.<br/>Zero LLM calls, zero payment tools.<br/>Missing/malformed verdict = 0.0 (fail-closed).<br/>Any MUST < 1.0 => BLOCK. Score < 80 => BLOCK.
    Gate-->>NextAPI: { eligible, weightedScore, blockedReasons }

    NextAPI->>DB: INSERT verification_report + approval_request
    alt Eligible = false
        NextAPI-->>Contractor: 200 OK (BLOCKED with failed MUST criteria & citations)
    else Eligible = true
        Client->>NextAPI: Review evidence & citations, confirm HITL approval
        NextAPI->>DB: Validate actor RBAC + tenant + transition HELD -> RELEASE_PENDING
        NextAPI->>Rail: Transfer funds (with Idempotency-Key)
        Rail-->>NextAPI: POST /api/escrow/webhook (HMAC-SHA256)
        NextAPI->>NextAPI: Verify signature with crypto.timingSafeEqual
        NextAPI->>DB: Transition RELEASE_PENDING -> RELEASED + append escrow_events
    end
```

---

## 6. Security Boundaries & Trust Zones

```mermaid
flowchart TB
    subgraph Z0["Zone 0: Untrusted Internet"]
        Browser["User Browser / Mobile"]
        WebhookSrc["External Payment Webhooks"]
        UntrustedDoc["Client Chat / Deliverable Text\n(Prompt Injection Risk)"]
    end

    subgraph Z1["Zone 1: Edge / DMZ"]
        EdgeProxy["proxy.ts\nRate Limit + Security Headers"]
        CSP["Strict CSP & HSTS"]
    end

    subgraph Z2["Zone 2: Authenticated Application Tier"]
        AuthGuard["requireAuthentication(request)\n+ RBAC + Account Boundary"]
        ZodVal["Zod 4 Schema Validation"]
        HMAC["HMAC-SHA256 + timingSafeEqual"]
        DetGate["Deterministic Release Gate\n(No LLM, No Payment Tools)"]
    end

    subgraph Z3["Zone 3: Sandboxed AI Runtime"]
        Delim["Untrusted-Data Delimiters\n& Output Schema Enforcement"]
        Circuit["Provider-Agnostic Router\n+ Token Budget + Circuit Breaker"]
    end

    subgraph Z4["Zone 4: Isolated Data Plane"]
        AppRW["app_rw Role\n(NOSUPERUSER, NOBYPASSRLS)"]
        RLS["FORCE ROW LEVEL SECURITY\nFail-Closed app.current_tenant_id"]
        ImmLog["Append-Only Triggers\n(estimates, escrow_events, audit_logs)"]
        TenantCache["tenantKey(tenantId, ns, id)"]
    end

    Browser --> EdgeProxy --> AuthGuard --> ZodVal
    WebhookSrc --> EdgeProxy --> HMAC
    UntrustedDoc --> Delim --> Circuit
    Circuit -.->|Parsed verdicts only| DetGate
    ZodVal --> DetGate
    DetGate --> AppRW --> RLS --> ImmLog
    AuthGuard --> TenantCache
```

---

## 7. Core Design Patterns

1. **PgBouncer Transaction Pooling + Fail-Closed RLS:**
   Every DB request wraps queries in a transaction executing `SET LOCAL app.current_tenant_id = '<uuid>';`. RLS policies evaluate `tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid`. When the setting is absent or blank, `NULLIF` returns `NULL`, and `tenant_id = NULL` evaluates to `UNKNOWN` (denied — **fail-closed**).
2. **Hybrid RAG with Reciprocal Rank Fusion (RRF):**
   Combines `pgvector` HNSW cosine similarity (`vector(1024)`) with PostgreSQL full-text `tsvector` GIN ranking using RRF (`1 / (k + rank)`), strictly pre-filtered by `tenant_id` via `FORCE RLS`.
3. **Integer Minor-Unit Money Arithmetic:**
   SQL columns use `BIGINT`; TypeScript (`lib/money.ts`) validates safe integers and computes exact percentages/caps (`0.5%` capped at `15000` cents; `BD_PSO_TCSA` buyer fee forced to `0`; `50/50` ERQ split without floating-point rounding drift).
4. **Immutable Append-Only Financial & Audit Records:**
   Estimates cannot be hard-deleted (`DELETE` blocked by API `405` + DB trigger). `escrow_events` and `audit_logs` are append-only.
5. **Dual-Implementation Policy Gate Parity:**
   Both `lib/release-policy-gate.ts` (TypeScript) and `services/ai-runtime/app/policy/release_gate.py` (Python) enforce identical fail-closed math (`MUST=2`, `OPTIONAL=1`, `PASS=1.0`, `PARTIAL=0.5`, `FAIL=0.0`, threshold `>= 80.0`, every `MUST === 1.0`).
