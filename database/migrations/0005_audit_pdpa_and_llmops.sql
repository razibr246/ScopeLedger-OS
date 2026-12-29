-- =============================================================================
-- Migration 0005: Immutable Audit Logs, PDPA Consent, Prompt Registry & LLMOps
-- Engine: PostgreSQL 18+
-- Tables: audit_logs, consent_records, prompt_versions, usage_records, ai_feedback
-- Idempotent: Safe to re-run
-- =============================================================================

-- 1. Audit Logs (append-only immutable security & compliance trail)
CREATE TABLE IF NOT EXISTS audit_logs (
  tenant_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  actor_id            UUID,
  actor_type          TEXT NOT NULL DEFAULT 'user' CHECK (actor_type IN ('user', 'system', 'agent', 'webhook')),
  actor_role          TEXT,
  action              TEXT NOT NULL CHECK (length(trim(action)) > 0),
  resource_type       TEXT NOT NULL CHECK (length(trim(resource_type)) > 0),
  resource_id         UUID,
  request_trace_id    TEXT,
  ip_hash             CHAR(64) CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'),
  before_hash         CHAR(64) CHECK (before_hash IS NULL OR before_hash ~ '^[0-9a-f]{64}$'),
  after_hash          CHAR(64) CHECK (after_hash IS NULL OR after_hash ~ '^[0-9a-f]{64}$'),
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_time
  ON audit_logs (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_resource
  ON audit_logs (tenant_id, resource_type, resource_id, created_at DESC);

-- 2. Consent Records (PDPA / data-protection explicit consent ledger)
CREATE TABLE IF NOT EXISTS consent_records (
  tenant_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  subject_id          UUID NOT NULL,
  purpose             TEXT NOT NULL CHECK (purpose IN (
                        'ai_processing',
                        'cross_border_transfer',
                        'escrow_settlement',
                        'erq_reporting',
                        'product_analytics',
                        'marketing'
                      )),
  lawful_basis        TEXT NOT NULL CHECK (lawful_basis IN ('consent', 'contract', 'legal_obligation', 'legitimate_interest')),
  policy_version      TEXT NOT NULL CHECK (length(trim(policy_version)) > 0),
  locale              TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'bn')),
  granted             BOOLEAN NOT NULL,
  granted_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at          TIMESTAMPTZ,
  evidence_hash       CHAR(64) CHECK (evidence_hash IS NULL OR evidence_hash ~ '^[0-9a-f]{64}$'),
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_consent_records_subject
  ON consent_records (tenant_id, subject_id, purpose, created_at DESC);

-- 3. Prompt Versions (immutable versioned prompt package registry)
CREATE TABLE IF NOT EXISTS prompt_versions (
  tenant_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  agent_name          TEXT NOT NULL CHECK (length(trim(agent_name)) > 0),
  version             TEXT NOT NULL CHECK (length(trim(version)) > 0),
  schema_version      TEXT NOT NULL DEFAULT '1.0',
  model_tier          TEXT NOT NULL CHECK (model_tier IN ('fast', 'balanced', 'reasoning', 'embedding')),
  sha256_hash         CHAR(64) NOT NULL CHECK (sha256_hash ~ '^[0-9a-f]{64}$'),
  status              TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'deprecated', 'retired')),
  activated_at        TIMESTAMPTZ,
  deprecated_at       TIMESTAMPTZ,
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_prompt_versions_agent_ver UNIQUE (tenant_id, agent_name, version)
);

-- 4. Usage Records (LLMOps token & cost metering in micro-USD)
CREATE TABLE IF NOT EXISTS usage_records (
  tenant_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  agent_run_id        UUID,
  prompt_version_id   UUID,
  provider            TEXT NOT NULL CHECK (length(trim(provider)) > 0),
  model_name          TEXT NOT NULL CHECK (length(trim(model_name)) > 0),
  input_tokens        INT NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens       INT NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cached_tokens       INT NOT NULL DEFAULT 0 CHECK (cached_tokens >= 0),
  cost_micro_usd      BIGINT NOT NULL DEFAULT 0 CHECK (cost_micro_usd >= 0),
  latency_ms          INT CHECK (latency_ms IS NULL OR latency_ms >= 0),
  recorded_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT fk_usage_records_run
    FOREIGN KEY (tenant_id, agent_run_id)
    REFERENCES agent_runs (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_usage_records_prompt
    FOREIGN KEY (tenant_id, prompt_version_id)
    REFERENCES prompt_versions (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_usage_records_tenant_time
  ON usage_records (tenant_id, recorded_at DESC);

-- 5. AI Feedback (HITL eval signal & discrepancy tracking)
CREATE TABLE IF NOT EXISTS ai_feedback (
  tenant_id               UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                      UUID NOT NULL DEFAULT gen_random_uuid(),
  agent_run_id            UUID,
  verification_report_id  UUID,
  approval_request_id     UUID,
  rating                  SMALLINT CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  correction_category     TEXT CHECK (correction_category IS NULL OR correction_category IN (
                            'hallucination',
                            'missed_must_criterion',
                            'false_scope_creep',
                            'missed_scope_creep',
                            'translation_error',
                            'other'
                          )),
  comment                 TEXT,
  submitted_by            UUID,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT fk_ai_feedback_run
    FOREIGN KEY (tenant_id, agent_run_id)
    REFERENCES agent_runs (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_ai_feedback_report
    FOREIGN KEY (tenant_id, verification_report_id)
    REFERENCES verification_reports (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_ai_feedback_approval
    FOREIGN KEY (tenant_id, approval_request_id)
    REFERENCES approval_requests (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_ai_feedback_tenant_time
  ON ai_feedback (tenant_id, created_at DESC);

-- Triggers
DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_usage_records_immutable ON usage_records;
CREATE TRIGGER trg_usage_records_immutable
  BEFORE UPDATE OR DELETE ON usage_records
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_consent_records_updated_at ON consent_records;
CREATE TRIGGER trg_consent_records_updated_at
  BEFORE UPDATE ON consent_records
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_prompt_versions_updated_at ON prompt_versions;
CREATE TRIGGER trg_prompt_versions_updated_at
  BEFORE UPDATE ON prompt_versions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- FORCE Row-Level Security
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['audit_logs','consent_records','prompt_versions','usage_records','ai_feedback'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', t);
    EXECUTE format('DROP POLICY IF EXISTS %I_tenant_isolation ON %I;', t, t);
    EXECUTE format(
      'CREATE POLICY %I_tenant_isolation ON %I FOR ALL TO app_rw '
      'USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid) '
      'WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid);',
      t, t
    );
  END LOOP;
END
$$;

-- Least-privilege grants
GRANT SELECT, INSERT ON audit_logs, usage_records, ai_feedback TO app_rw;
REVOKE UPDATE, DELETE ON audit_logs, usage_records, ai_feedback FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON consent_records, prompt_versions TO app_rw;
REVOKE DELETE ON consent_records, prompt_versions FROM app_rw;
