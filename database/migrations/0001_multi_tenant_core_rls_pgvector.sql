-- =============================================================================
-- Migration 0001: Multi-Tenant Core, Restricted Role, FORCE RLS & pgvector
-- Engine: PostgreSQL 18+ with pgvector extension
-- Idempotent: Safe to re-run
-- =============================================================================

-- 1. Required extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Restricted runtime application role (no superuser, no bypassrls)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    CREATE ROLE app_rw
      WITH NOLOGIN
      NOSUPERUSER
      NOBYPASSRLS
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT;
  ELSE
    ALTER ROLE app_rw
      NOSUPERUSER
      NOBYPASSRLS
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT;
  END IF;
END
$$;

-- 3. Shared trigger functions
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- Fail-closed immutable/append-only guard (reused by ledgers, audit, events)
CREATE OR REPLACE FUNCTION prevent_hard_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Hard deletes are forbidden on table % (row id: %)', TG_TABLE_NAME, OLD.id
    USING ERRCODE = 'P0001';
END;
$$;

CREATE OR REPLACE FUNCTION prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % operations are forbidden', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'P0001';
END;
$$;

-- Helper for tenant session setting (fail-closed: returns NULL if unset/blank)
CREATE OR REPLACE FUNCTION current_tenant_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid;
$$;

-- 4. Organizations (Tenant Root)
CREATE TABLE IF NOT EXISTS organizations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug            TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  name            TEXT NOT NULL CHECK (length(trim(name)) > 0),
  country_code    CHAR(2) NOT NULL DEFAULT 'BD' CHECK (country_code ~ '^[A-Z]{2}$'),
  default_locale  TEXT NOT NULL DEFAULT 'en' CHECK (default_locale IN ('en', 'bn')),
  data_residency  TEXT NOT NULL DEFAULT 'ap-southeast-1',
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'archived')),
  metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_organizations_updated_at ON organizations;
CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_organizations_no_delete ON organizations;
CREATE TRIGGER trg_organizations_no_delete
  BEFORE DELETE ON organizations
  FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS organizations_tenant_isolation_select ON organizations;
CREATE POLICY organizations_tenant_isolation_select ON organizations
  FOR SELECT
  TO app_rw
  USING (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS organizations_tenant_isolation_update ON organizations;
CREATE POLICY organizations_tenant_isolation_update ON organizations
  FOR UPDATE
  TO app_rw
  USING (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 5. Tenant Memberships (maps users/accounts within a tenant boundary)
CREATE TABLE IF NOT EXISTS tenant_memberships (
  tenant_id       UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id              UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL,
  account_id      UUID,
  role_key        TEXT NOT NULL CHECK (length(trim(role_key)) > 0),
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_tenant_memberships_user_account UNIQUE (tenant_id, user_id, account_id)
);

CREATE INDEX IF NOT EXISTS idx_tenant_memberships_user
  ON tenant_memberships (tenant_id, user_id)
  WHERE is_active = TRUE;

DROP TRIGGER IF EXISTS trg_tenant_memberships_updated_at ON tenant_memberships;
CREATE TRIGGER trg_tenant_memberships_updated_at
  BEFORE UPDATE ON tenant_memberships
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_memberships_isolation ON tenant_memberships;
CREATE POLICY tenant_memberships_isolation ON tenant_memberships
  FOR ALL
  TO app_rw
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 6. Knowledge Chunks (Hybrid RAG: pgvector 1024-dim HNSW + tsvector GIN)
CREATE TABLE IF NOT EXISTS knowledge_chunks (
  tenant_id       UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id              UUID NOT NULL DEFAULT gen_random_uuid(),
  account_id      UUID,
  project_id      UUID,
  source_type     TEXT NOT NULL CHECK (source_type IN ('sow', 'clause', 'estimate', 'deliverable', 'policy', 'note')),
  source_id       UUID NOT NULL,
  chunk_index     INT NOT NULL CHECK (chunk_index >= 0),
  language        TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'bn')),
  content         TEXT NOT NULL CHECK (length(trim(content)) > 0),
  content_sha256  CHAR(64) NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  token_count     INT NOT NULL DEFAULT 0 CHECK (token_count >= 0),
  embedding       vector(1024),
  tsv             tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(content, ''))) STORED,
  metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_knowledge_chunks_source_idx UNIQUE (tenant_id, source_type, source_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_tenant_source
  ON knowledge_chunks (tenant_id, source_type, source_id);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_account
  ON knowledge_chunks (tenant_id, account_id)
  WHERE account_id IS NOT NULL;

-- Full-text search GIN index ('simple' config preserves Bengali Unicode tokens)
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_tsv_gin
  ON knowledge_chunks USING GIN (tsv);

-- Vector similarity HNSW index (cosine distance for 1024-dim embeddings)
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_embedding_hnsw
  ON knowledge_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

DROP TRIGGER IF EXISTS trg_knowledge_chunks_updated_at ON knowledge_chunks;
CREATE TRIGGER trg_knowledge_chunks_updated_at
  BEFORE UPDATE ON knowledge_chunks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_chunks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS knowledge_chunks_isolation ON knowledge_chunks;
CREATE POLICY knowledge_chunks_isolation ON knowledge_chunks
  FOR ALL
  TO app_rw
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 7. Least-privilege grants to app_rw
GRANT USAGE ON SCHEMA public TO app_rw;
GRANT SELECT, UPDATE ON organizations TO app_rw;
GRANT SELECT, INSERT, UPDATE ON tenant_memberships TO app_rw;
GRANT SELECT, INSERT, UPDATE ON knowledge_chunks TO app_rw;
GRANT EXECUTE ON FUNCTION current_tenant_id() TO app_rw;
