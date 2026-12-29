# ScopeLedger OS — Database Architecture & Migration Guide

> **Engine:** PostgreSQL 18 + `pgvector` (`vector(1024)` HNSW + `tsvector` GIN)
> **Pooling:** PgBouncer in `transaction` mode
> **Migrations:** Ordered, idempotent SQL files under [`database/migrations/`](file:///Users/razib/Downloads/ScopeLedger%20OS/database/migrations)

---

## 1. Migration Order & Table Inventory

| Migration | Purpose | Tables Created | Key Invariants |
|---|---|---|---|
| `0001_multi_tenant_core_rls_pgvector.sql` | Restricted role, tenant root, RLS helpers, hybrid RAG store | `organizations`, `tenant_memberships`, `knowledge_chunks` | `app_rw` (`NOSUPERUSER NOBYPASSRLS`), `FORCE ROW LEVEL SECURITY`, `vector(1024)` HNSW + `tsvector('simple')` GIN |
| `0002_estimates_and_line_items.sql` | Account-bound commercial estimates | `estimates`, `estimate_line_items` | `BIGINT` minor units, `quantity_milli` fixed-point, `draft → sent → accepted \| rejected` trigger, no hard deletes, `(tenant_id, idempotency_key)` unique |
| `0003_sow_rag_and_verification.sql` | SOW grounding, locked criteria, AI runs, HITL approval sheets | `sows`, `sow_clauses`, `acceptance_criteria`, `submissions`, `agent_runs`, `agent_steps`, `verification_reports`, `approval_requests` | `MUST=2`/`OPTIONAL=1` weight check, `gate_passed` invariant check, immutable `verification_reports` & `agent_steps`, mandatory discrepancy acknowledgment before approval |
| `0004_dual_rail_escrow_and_erq.sql` | Dual-rail escrow ledger, immutable event log, ERQ proof packs | `milestones`, `escrow_ledgers`, `escrow_events`, `export_proof_packs` | Hard `CHECK (rail <> 'BD_PSO_TCSA' OR buyer_fee_cents = 0)`, `>= 500000` poisha BDT threshold, state-machine trigger, append-only `escrow_events`, `erq_share_bps <= 5000` |
| `0005_audit_pdpa_and_llmops.sql` | Security audit, PDPA consent, prompt registry, LLMOps metering | `audit_logs`, `consent_records`, `prompt_versions`, `usage_records`, `ai_feedback` | Immutable `audit_logs` & `usage_records`, SHA-256 prompt hashes, micro-USD cost tracking, EN/BN consent locale |

---

## 2. Entity-Relationship Overview

```mermaid
erDiagram
  organizations ||--o{ tenant_memberships : scopes
  organizations ||--o{ knowledge_chunks : owns
  organizations ||--o{ estimates : owns
  estimates ||--o{ estimate_line_items : contains
  estimates ||--o{ sows : grounds
  sows ||--o{ sow_clauses : contains
  sows ||--o{ acceptance_criteria : locks
  sow_clauses ||--o{ acceptance_criteria : cites
  sows ||--o{ submissions : receives
  submissions ||--o{ verification_reports : evaluated_by
  agent_runs ||--o{ agent_steps : logs
  agent_runs ||--o{ verification_reports : produces
  verification_reports ||--o{ approval_requests : gates
  sows ||--o{ milestones : defines
  milestones ||--|| escrow_ledgers : funded_by
  escrow_ledgers ||--o{ escrow_events : records
  escrow_ledgers ||--o{ export_proof_packs : proves
  agent_runs ||--o{ usage_records : meters
  prompt_versions ||--o{ usage_records : versions
```

---

## 3. Multi-Tenancy & RLS Invariants

Every tenant-scoped table enforces **defense-in-depth** isolation across four independent layers:

1. **Restricted runtime role (`app_rw`)**
   - Created with `NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT`.
   - Runtime services connect as a login role granted `app_rw` (or enable login with a secret managed outside git). Migrations run separately via `DATABASE_DIRECT_URL`.
   - `DELETE` is explicitly revoked from `app_rw` on financial, SOW, approval, and audit tables.
   - `UPDATE` is also revoked on append-only tables (`verification_reports`, `agent_steps`, `escrow_events`, `audit_logs`, `usage_records`).

2. **`FORCE ROW LEVEL SECURITY` on every table**
   - Both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` are applied so table owners cannot accidentally bypass tenant policies.

3. **Fail-closed session predicate**
   ```sql
   tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
   ```
   - `current_setting(..., true)` returns `NULL` when unset (instead of throwing or defaulting).
   - `NULLIF(..., '')` converts empty strings (e.g. after pool resets) to `NULL`.
   - In SQL, `tenant_id = NULL` evaluates to `UNKNOWN` → **zero rows returned, all writes rejected**.

4. **Tenant-leading composite PKs & FKs**
   - Primary keys are `(tenant_id, id)` and all foreign keys are `(tenant_id, <ref>_id)`.
   - Even if an application bug bypassed RLS, PostgreSQL refuses cross-tenant joins/inserts at the constraint level.

### PgBouncer Transaction-Mode Contract

Because PgBouncer runs with `POOL_MODE=transaction` (see [`docker-compose.yml`](file:///Users/razib/Downloads/ScopeLedger%20OS/docker-compose.yml)), **never** use session-level `SET app.current_tenant_id = ...`. Always scope it to the active transaction using `SET LOCAL`:

```sql
BEGIN;
SELECT set_config('app.current_tenant_id', $1::text, true); -- true == SET LOCAL
-- All queries execute under app_rw and see ONLY tenant $1
SELECT id, estimate_number, status, total_minor
FROM estimates
WHERE account_id = $2::uuid
ORDER BY created_at DESC
LIMIT 50;
COMMIT;
```

> **Note:** `set_config(name, value, is_local := true)` works cleanly with parameterized queries (unlike `SET LOCAL`, which does not accept `$1` placeholders in PostgreSQL) and automatically resets when the transaction commits or rolls back.

---

## 4. Hybrid RRF Search Query (`pgvector` + `tsvector`)

ScopeLedger OS combines dense cosine similarity (`vector(1024)` with HNSW) and lexical full-text search (`tsvector` with `'simple'` config so Bengali Unicode tokens are preserved) using **Reciprocal Rank Fusion (RRF)**.

With `pgvector` 0.8+, set `hnsw.iterative_scan = relaxed_order` inside the transaction so **tenant-filtered RLS queries never suffer from premature empty results** (the classic HNSW post-filtering recall bug):

```sql
BEGIN;
SELECT set_config('app.current_tenant_id', $1::text, true);
SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true);

WITH params AS (
  SELECT
    $2::vector(1024) AS query_embedding,
    plainto_tsquery('simple', $3::text) AS query_tsv,
    60::double precision AS rrf_k
),
vector_hits AS (
  SELECT
    kc.id,
    kc.source_type,
    kc.source_id,
    kc.language,
    kc.content,
    ROW_NUMBER() OVER (ORDER BY kc.embedding <=> (SELECT query_embedding FROM params)) AS v_rank
  FROM knowledge_chunks kc
  WHERE kc.embedding IS NOT NULL
    AND ($4::uuid IS NULL OR kc.account_id = $4::uuid)
  ORDER BY kc.embedding <=> (SELECT query_embedding FROM params)
  LIMIT 40
),
lexical_hits AS (
  SELECT
    kc.id,
    kc.source_type,
    kc.source_id,
    kc.language,
    kc.content,
    ROW_NUMBER() OVER (ORDER BY ts_rank_cd(kc.tsv, (SELECT query_tsv FROM params)) DESC) AS l_rank
  FROM knowledge_chunks kc
  WHERE kc.tsv @@ (SELECT query_tsv FROM params)
    AND ($4::uuid IS NULL OR kc.account_id = $4::uuid)
  ORDER BY ts_rank_cd(kc.tsv, (SELECT query_tsv FROM params)) DESC
  LIMIT 40
),
fused AS (
  SELECT
    COALESCE(v.id, l.id) AS id,
    COALESCE(v.source_type, l.source_type) AS source_type,
    COALESCE(v.source_id, l.source_id) AS source_id,
    COALESCE(v.language, l.language) AS language,
    COALESCE(v.content, l.content) AS content,
    COALESCE(1.0 / ((SELECT rrf_k FROM params) + v.v_rank), 0.0)
    + COALESCE(1.0 / ((SELECT rrf_k FROM params) + l.l_rank), 0.0) AS rrf_score,
    v.v_rank,
    l.l_rank
  FROM vector_hits v
  FULL OUTER JOIN lexical_hits l ON v.id = l.id
)
SELECT id, source_type, source_id, language, content, rrf_score, v_rank, l_rank
FROM fused
ORDER BY rrf_score DESC
LIMIT 12;
COMMIT;
```

---

## 5. Expand-and-Contract Migration Guide

To avoid table locks and downtime during schema evolution on PostgreSQL 18:

1. **Expand (Migration N)**
   - Add new nullable columns, new tables, or new indexes using `CREATE INDEX CONCURRENTLY` (outside a transaction block).
   - Never rename or drop active columns in the same release as application code changes.
   - Add new constraints as `NOT VALID` first, then run `ALTER TABLE ... VALIDATE CONSTRAINT ...` in a separate step to avoid `ACCESS EXCLUSIVE` locks blocking reads/writes.

2. **Backfill & Dual-Write**
   - Deploy application code that reads old/new gracefully and dual-writes to both.
   - Backfill historical rows in bounded batches (e.g., 5,000 rows per transaction with short sleeps) under the correct tenant context.

3. **Cutover**
   - Switch application reads to the new column/table once backfill lag reaches zero and consistency checks pass.
   - Monitor error rates and query plans (`EXPLAIN (ANALYZE, BUFFERS)`).

4. **Contract (Migration N+1)**
   - After at least one full deploy cycle, remove dual-writes and drop deprecated columns/indexes in a dedicated cleanup migration.
   - Keep `estimates`, `escrow_ledgers`, `escrow_events`, `verification_reports`, and `audit_logs` free of destructive `DROP` / `DELETE` operations.

### Rollback Rules
- Every migration is idempotent (`IF NOT EXISTS`, `DROP TRIGGER IF EXISTS`, `DROP POLICY IF EXISTS`).
- Forward-fix preferred over destructive down-migrations for append-only ledgers.
- Always run migrations inside a staging copy before production and verify `pg_class.relforcerowsecurity = true` for all tenant tables.

---

## 6. Local Development Bootstrap

```bash
# 1. Copy startup-safe env template (zero real secrets)
cp .env.example .env

# 2. Start PostgreSQL 18 + pgvector, PgBouncer, Redis, and MinIO
docker compose up -d

# 3. Verify container healthchecks
docker compose ps

# 4. Verify RLS enforcement and app_rw privileges
docker compose exec postgres psql -U postgres -d scopeledger -c "
  SELECT tablename, rowsecurity, relforcerowsecurity
  FROM pg_tables t
  JOIN pg_class c ON c.relname = t.tablename
  WHERE t.schemaname = 'public'
  ORDER BY tablename;
"

docker compose exec postgres psql -U postgres -d scopeledger -c "
  SELECT rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb
  FROM pg_roles
  WHERE rolname = 'app_rw';
"
```

Expected:
- Every tenant table reports `rowsecurity = t` and `relforcerowsecurity = t`.
- `app_rw` reports `rolsuper = f`, `rolbypassrls = f`, `rolcreaterole = f`, `rolcreatedb = f`.
