-- =============================================================================
-- Migration 0003: SOW RAG, Acceptance Criteria, Verification & HITL Approvals
-- Engine: PostgreSQL 18+ with pgvector
-- Tables: sows, sow_clauses, acceptance_criteria, submissions,
--         verification_reports, approval_requests, agent_runs, agent_steps
-- Idempotent: Safe to re-run
-- =============================================================================

-- 1. Statements of Work (SOWs)
CREATE TABLE IF NOT EXISTS sows (
  tenant_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  account_id          UUID NOT NULL,
  project_id          UUID,
  estimate_id         UUID,
  sow_number          TEXT NOT NULL CHECK (length(trim(sow_number)) > 0),
  title               TEXT NOT NULL CHECK (length(trim(title)) > 0),
  version             INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'locked', 'superseded', 'archived')),
  language            TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'bn')),
  content_sha256      CHAR(64) CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$'),
  locked_at           TIMESTAMPTZ,
  locked_by           UUID,
  created_by          UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_sows_tenant_number_version UNIQUE (tenant_id, sow_number, version),
  CONSTRAINT fk_sows_estimate
    FOREIGN KEY (tenant_id, estimate_id)
    REFERENCES estimates (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sows_tenant_account
  ON sows (tenant_id, account_id, status);

-- 2. SOW Clauses (verbatim grounding store for Scope Guard & Verifier)
CREATE TABLE IF NOT EXISTS sow_clauses (
  tenant_id           UUID NOT NULL,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  sow_id              UUID NOT NULL,
  clause_code         TEXT NOT NULL CHECK (length(trim(clause_code)) > 0),
  section_title       TEXT,
  position            INT NOT NULL DEFAULT 0 CHECK (position >= 0),
  language            TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'bn')),
  verbatim_text       TEXT NOT NULL CHECK (length(trim(verbatim_text)) > 0),
  text_sha256         CHAR(64) NOT NULL CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
  embedding           vector(1024),
  tsv                 tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(verbatim_text, ''))) STORED,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_sow_clauses_code UNIQUE (tenant_id, sow_id, clause_code),
  CONSTRAINT fk_sow_clauses_sow
    FOREIGN KEY (tenant_id, sow_id)
    REFERENCES sows (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sow_clauses_sow_pos
  ON sow_clauses (tenant_id, sow_id, position ASC);

CREATE INDEX IF NOT EXISTS idx_sow_clauses_tsv_gin
  ON sow_clauses USING GIN (tsv);

CREATE INDEX IF NOT EXISTS idx_sow_clauses_embedding_hnsw
  ON sow_clauses USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- 3. Acceptance Criteria (locked criteria fed into deterministic release gate)
CREATE TABLE IF NOT EXISTS acceptance_criteria (
  tenant_id           UUID NOT NULL,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  sow_id              UUID NOT NULL,
  clause_id           UUID,
  criterion_code      TEXT NOT NULL CHECK (length(trim(criterion_code)) > 0),
  description         TEXT NOT NULL CHECK (length(trim(description)) > 0),
  priority            TEXT NOT NULL CHECK (priority IN ('MUST', 'OPTIONAL')),
  weight              INT NOT NULL CHECK (weight IN (1, 2)),
  is_locked           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_acceptance_criteria_code UNIQUE (tenant_id, sow_id, criterion_code),
  CONSTRAINT chk_acceptance_criteria_priority_weight CHECK (
    (priority = 'MUST' AND weight = 2) OR (priority = 'OPTIONAL' AND weight = 1)
  ),
  CONSTRAINT fk_acceptance_criteria_sow
    FOREIGN KEY (tenant_id, sow_id)
    REFERENCES sows (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_acceptance_criteria_clause
    FOREIGN KEY (tenant_id, clause_id)
    REFERENCES sow_clauses (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_acceptance_criteria_sow
  ON acceptance_criteria (tenant_id, sow_id, priority);

-- 4. Deliverable Submissions (untrusted external input)
CREATE TABLE IF NOT EXISTS submissions (
  tenant_id           UUID NOT NULL,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  sow_id              UUID NOT NULL,
  project_id          UUID,
  submitted_by        UUID,
  title               TEXT NOT NULL CHECK (length(trim(title)) > 0),
  summary_text        TEXT,
  artifact_uri        TEXT,
  artifact_sha256     CHAR(64) CHECK (artifact_sha256 IS NULL OR artifact_sha256 ~ '^[0-9a-f]{64}$'),
  status              TEXT NOT NULL DEFAULT 'submitted'
                        CHECK (status IN ('submitted', 'verifying', 'verified', 'rejected', 'superseded')),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT fk_submissions_sow
    FOREIGN KEY (tenant_id, sow_id)
    REFERENCES sows (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_submissions_sow_status
  ON submissions (tenant_id, sow_id, status, created_at DESC);

-- 5. Agent Runs (structured trace — zero private chain-of-thought)
CREATE TABLE IF NOT EXISTS agent_runs (
  tenant_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  trace_id            TEXT NOT NULL CHECK (length(trim(trace_id)) > 0),
  agent_name          TEXT NOT NULL CHECK (length(trim(agent_name)) > 0),
  prompt_version      TEXT NOT NULL,
  model_name          TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'running'
                        CHECK (status IN ('running', 'succeeded', 'failed', 'blocked', 'timed_out')),
  input_sha256        CHAR(64) CHECK (input_sha256 IS NULL OR input_sha256 ~ '^[0-9a-f]{64}$'),
  total_tokens        INT NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  cost_micro_usd      BIGINT NOT NULL DEFAULT 0 CHECK (cost_micro_usd >= 0),
  latency_ms          INT CHECK (latency_ms IS NULL OR latency_ms >= 0),
  error_code          TEXT,
  started_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_agent_runs_trace
  ON agent_runs (tenant_id, trace_id);

-- 6. Agent Steps (ordered step rail entries)
CREATE TABLE IF NOT EXISTS agent_steps (
  tenant_id           UUID NOT NULL,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  agent_run_id        UUID NOT NULL,
  step_index          INT NOT NULL CHECK (step_index >= 0),
  step_type           TEXT NOT NULL CHECK (step_type IN ('retrieve', 'classify', 'verify', 'policy_gate', 'format', 'tool_call')),
  label               TEXT NOT NULL CHECK (length(trim(label)) > 0),
  status              TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'warning', 'failed')),
  summary             TEXT,
  latency_ms          INT CHECK (latency_ms IS NULL OR latency_ms >= 0),
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_agent_steps_run_idx UNIQUE (tenant_id, agent_run_id, step_index),
  CONSTRAINT fk_agent_steps_run
    FOREIGN KEY (tenant_id, agent_run_id)
    REFERENCES agent_runs (tenant_id, id)
    ON DELETE RESTRICT
);

-- 7. Verification Reports (deterministic policy gate output snapshot)
CREATE TABLE IF NOT EXISTS verification_reports (
  tenant_id           UUID NOT NULL,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  sow_id              UUID NOT NULL,
  submission_id       UUID NOT NULL,
  agent_run_id        UUID,
  policy_version      TEXT NOT NULL DEFAULT '1.0.0',
  weighted_score      NUMERIC(5,2) NOT NULL CHECK (weighted_score BETWEEN 0 AND 100),
  all_must_passed     BOOLEAN NOT NULL,
  missing_criteria    TEXT[] NOT NULL DEFAULT '{}',
  gate_passed         BOOLEAN NOT NULL,
  verdicts            JSONB NOT NULL DEFAULT '[]'::jsonb,
  report_sha256       CHAR(64) NOT NULL CHECK (report_sha256 ~ '^[0-9a-f]{64}$'),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT chk_gate_passed_invariant CHECK (
    gate_passed = (all_must_passed AND weighted_score >= 80.00 AND cardinality(missing_criteria) = 0)
  ),
  CONSTRAINT fk_verification_reports_sow
    FOREIGN KEY (tenant_id, sow_id)
    REFERENCES sows (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_verification_reports_submission
    FOREIGN KEY (tenant_id, submission_id)
    REFERENCES submissions (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_verification_reports_run
    FOREIGN KEY (tenant_id, agent_run_id)
    REFERENCES agent_runs (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_verification_reports_submission
  ON verification_reports (tenant_id, submission_id, created_at DESC);

-- 8. Approval Requests (Strategic-Friction HITL Gate)
CREATE TABLE IF NOT EXISTS approval_requests (
  tenant_id                    UUID NOT NULL,
  id                           UUID NOT NULL DEFAULT gen_random_uuid(),
  verification_report_id       UUID NOT NULL,
  status                       TEXT NOT NULL DEFAULT 'pending'
                                 CHECK (status IN ('pending', 'approved', 'rejected', 'dispute', 'overridden', 'expired')),
  discrepancy_ack_required     BOOLEAN NOT NULL DEFAULT FALSE,
  discrepancy_acknowledged_at  TIMESTAMPTZ,
  discrepancy_acknowledged_by  UUID,
  requested_by                 UUID,
  decided_by                   UUID,
  decided_at                   TIMESTAMPTZ,
  override_reason              TEXT,
  expires_at                   TIMESTAMPTZ,
  created_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT chk_approval_discrepancy_ack CHECK (
    status <> 'approved'
    OR discrepancy_ack_required = FALSE
    OR discrepancy_acknowledged_at IS NOT NULL
  ),
  CONSTRAINT fk_approval_requests_report
    FOREIGN KEY (tenant_id, verification_report_id)
    REFERENCES verification_reports (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_approval_requests_status
  ON approval_requests (tenant_id, status, created_at DESC);

-- Triggers for updated_at and immutability
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sows','sow_clauses','acceptance_criteria','submissions','agent_runs','approval_requests'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON %I;', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at();', t, t);
  END LOOP;
END
$$;

DROP TRIGGER IF EXISTS trg_verification_reports_immutable ON verification_reports;
CREATE TRIGGER trg_verification_reports_immutable
  BEFORE UPDATE OR DELETE ON verification_reports
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_agent_steps_immutable ON agent_steps;
CREATE TRIGGER trg_agent_steps_immutable
  BEFORE UPDATE OR DELETE ON agent_steps
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

-- FORCE Row-Level Security on all 8 tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'sows','sow_clauses','acceptance_criteria','submissions',
    'verification_reports','approval_requests','agent_runs','agent_steps'
  ] LOOP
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
GRANT SELECT, INSERT, UPDATE ON sows, sow_clauses, acceptance_criteria, submissions, agent_runs, approval_requests TO app_rw;
GRANT SELECT, INSERT ON verification_reports, agent_steps TO app_rw;
REVOKE UPDATE, DELETE ON verification_reports, agent_steps FROM app_rw;
REVOKE DELETE ON sows, sow_clauses, acceptance_criteria, submissions, agent_runs, approval_requests FROM app_rw;
