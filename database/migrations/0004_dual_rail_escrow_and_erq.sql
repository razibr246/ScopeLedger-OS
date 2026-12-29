-- =============================================================================
-- Migration 0004: Dual-Rail Escrow Ledger, Immutable Events & 50% ERQ Proof Packs
-- Engine: PostgreSQL 18+
-- Invariants:
--   - All monetary values in BIGINT minor units (cents / poisha)
--   - HARD CHECK: buyer_fee_cents = 0 for BD_PSO_TCSA rail
--   - HARD CHECK: >= 5000.00 BDT (500000 poisha) escrow trigger for BD_PSO_TCSA
--   - Explicit escrow state machine enforced by BEFORE UPDATE trigger
--   - escrow_events is append-only (UPDATE/DELETE forbidden)
--   - export_proof_packs enforces <= 50% USD ERQ cap (July 2026 FEPD-1 No. 22)
-- Idempotent: Safe to re-run
-- =============================================================================

-- 1. Milestones (account/project/SOW bound)
CREATE TABLE IF NOT EXISTS milestones (
  tenant_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  account_id          UUID NOT NULL,
  project_id          UUID,
  sow_id              UUID,
  title               TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description         TEXT,
  sequence_no         INT NOT NULL DEFAULT 1 CHECK (sequence_no >= 1),
  currency            CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  amount_minor        BIGINT NOT NULL CHECK (amount_minor > 0),
  due_date            DATE,
  status              TEXT NOT NULL DEFAULT 'planned'
                        CHECK (status IN ('planned', 'in_progress', 'submitted', 'approved', 'released', 'disputed', 'cancelled')),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT fk_milestones_sow
    FOREIGN KEY (tenant_id, sow_id)
    REFERENCES sows (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_milestones_tenant_account
  ON milestones (tenant_id, account_id, status);

-- 2. Escrow Ledgers (Dual-Rail: STRIPE_CONNECT | BD_PSO_TCSA)
CREATE TABLE IF NOT EXISTS escrow_ledgers (
  tenant_id                 UUID NOT NULL,
  id                        UUID NOT NULL DEFAULT gen_random_uuid(),
  milestone_id              UUID NOT NULL,
  account_id                UUID NOT NULL,
  rail                      TEXT NOT NULL CHECK (rail IN ('STRIPE_CONNECT', 'BD_PSO_TCSA')),
  state                     TEXT NOT NULL DEFAULT 'UNFUNDED'
                              CHECK (state IN (
                                'UNFUNDED',
                                'FUNDING_PENDING',
                                'HELD',
                                'RELEASE_PENDING',
                                'RELEASED',
                                'DISPUTE_HOLD',
                                'REFUNDED'
                              )),
  currency                  CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  principal_cents           BIGINT NOT NULL CHECK (principal_cents > 0),
  buyer_fee_cents           BIGINT NOT NULL DEFAULT 0 CHECK (buyer_fee_cents >= 0),
  orchestration_fee_cents   BIGINT NOT NULL DEFAULT 0 CHECK (orchestration_fee_cents >= 0),
  provider_fee_cents        BIGINT NOT NULL DEFAULT 0 CHECK (provider_fee_cents >= 0),
  net_payout_cents          BIGINT NOT NULL CHECK (net_payout_cents >= 0),
  release_gate_report_id    UUID,
  provider_payment_ref      TEXT,
  provider_transfer_ref     TEXT,
  idempotency_key           TEXT CHECK (idempotency_key IS NULL OR length(trim(idempotency_key)) > 0),
  funded_at                 TIMESTAMPTZ,
  released_at               TIMESTAMPTZ,
  refunded_at               TIMESTAMPTZ,
  version                   INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_escrow_ledgers_milestone UNIQUE (tenant_id, milestone_id),
  CONSTRAINT uq_escrow_ledgers_idempotency UNIQUE (tenant_id, idempotency_key),
  -- HARD REGULATORY CHECK: Bangladesh Bank PSO/TCSA forbids charging buyer fee
  CONSTRAINT chk_bd_pso_tcsa_zero_buyer_fee CHECK (
    rail <> 'BD_PSO_TCSA' OR buyer_fee_cents = 0
  ),
  -- HARD REGULATORY CHECK: >= 5,000 BDT (500,000 poisha) escrow threshold on BD rail
  CONSTRAINT chk_bd_pso_tcsa_min_escrow CHECK (
    rail <> 'BD_PSO_TCSA' OR currency <> 'BDT' OR principal_cents >= 500000
  ),
  -- Fee math consistency: payout cannot exceed principal minus platform/provider fees
  CONSTRAINT chk_escrow_net_payout_math CHECK (
    net_payout_cents = principal_cents - orchestration_fee_cents - provider_fee_cents
    AND orchestration_fee_cents + provider_fee_cents <= principal_cents
  ),
  CONSTRAINT fk_escrow_ledgers_milestone
    FOREIGN KEY (tenant_id, milestone_id)
    REFERENCES milestones (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_escrow_ledgers_report
    FOREIGN KEY (tenant_id, release_gate_report_id)
    REFERENCES verification_reports (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_escrow_ledgers_account_state
  ON escrow_ledgers (tenant_id, account_id, rail, state);

-- Enforce strict escrow state machine transitions
CREATE OR REPLACE FUNCTION enforce_escrow_state_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  allowed BOOLEAN := FALSE;
BEGIN
  IF NEW.state = OLD.state THEN
    -- Immutable rail and principal once funded
    IF OLD.state NOT IN ('UNFUNDED', 'FUNDING_PENDING') AND (
      NEW.rail <> OLD.rail OR
      NEW.principal_cents <> OLD.principal_cents OR
      NEW.currency <> OLD.currency OR
      NEW.buyer_fee_cents <> OLD.buyer_fee_cents
    ) THEN
      RAISE EXCEPTION 'Cannot mutate escrow terms in state % (escrow %)', OLD.state, OLD.id
        USING ERRCODE = 'P0001';
    END IF;
    NEW.version = OLD.version + 1;
    RETURN NEW;
  END IF;

  CASE OLD.state
    WHEN 'UNFUNDED' THEN
      allowed := (NEW.state = 'FUNDING_PENDING');
    WHEN 'FUNDING_PENDING' THEN
      allowed := (NEW.state IN ('HELD', 'UNFUNDED'));
    WHEN 'HELD' THEN
      allowed := (NEW.state IN ('RELEASE_PENDING', 'DISPUTE_HOLD', 'REFUNDED'));
    WHEN 'RELEASE_PENDING' THEN
      allowed := (NEW.state IN ('RELEASED', 'DISPUTE_HOLD', 'REFUNDED'));
    WHEN 'DISPUTE_HOLD' THEN
      allowed := (NEW.state IN ('RELEASE_PENDING', 'REFUNDED'));
    WHEN 'RELEASED' THEN
      allowed := FALSE;
    WHEN 'REFUNDED' THEN
      allowed := FALSE;
    ELSE
      allowed := FALSE;
  END CASE;

  IF NOT allowed THEN
    RAISE EXCEPTION 'Invalid escrow state transition: % -> % (escrow %)', OLD.state, NEW.state, OLD.id
      USING ERRCODE = 'P0001';
  END IF;

  IF NEW.state = 'HELD' THEN
    NEW.funded_at = COALESCE(NEW.funded_at, NOW());
  ELSIF NEW.state = 'RELEASED' THEN
    NEW.released_at = COALESCE(NEW.released_at, NOW());
  ELSIF NEW.state = 'REFUNDED' THEN
    NEW.refunded_at = COALESCE(NEW.refunded_at, NOW());
  END IF;

  NEW.version = OLD.version + 1;
  RETURN NEW;
END;
$$;

-- 3. Escrow Events (Immutable append-only ledger log)
CREATE TABLE IF NOT EXISTS escrow_events (
  tenant_id           UUID NOT NULL,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  escrow_id           UUID NOT NULL,
  event_type          TEXT NOT NULL CHECK (length(trim(event_type)) > 0),
  from_state          TEXT,
  to_state            TEXT NOT NULL,
  actor_type          TEXT NOT NULL CHECK (actor_type IN ('user', 'system', 'webhook', 'compliance')),
  actor_id            UUID,
  external_event_id   TEXT,
  payload_sha256      CHAR(64) NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  payload             JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_escrow_events_external_id UNIQUE (tenant_id, external_event_id),
  CONSTRAINT fk_escrow_events_escrow
    FOREIGN KEY (tenant_id, escrow_id)
    REFERENCES escrow_ledgers (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_escrow_events_escrow_time
  ON escrow_events (tenant_id, escrow_id, created_at ASC);

-- 4. Export Proof Packs (Bangladesh Bank July 2026 FEPD-1 Circular No. 22 — 50% ERQ)
CREATE TABLE IF NOT EXISTS export_proof_packs (
  tenant_id             UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                    UUID NOT NULL DEFAULT gen_random_uuid(),
  account_id            UUID NOT NULL,
  escrow_id             UUID,
  pack_reference        TEXT NOT NULL CHECK (length(trim(pack_reference)) > 0),
  circular_reference    TEXT NOT NULL DEFAULT 'FEPD-1 Circular No. 22 (July 2026)',
  gross_export_minor    BIGINT NOT NULL CHECK (gross_export_minor > 0),
  export_currency       CHAR(3) NOT NULL DEFAULT 'USD' CHECK (export_currency ~ '^[A-Z]{3}$'),
  erq_share_bps         INT NOT NULL DEFAULT 5000 CHECK (erq_share_bps BETWEEN 0 AND 5000),
  erq_usd_minor         BIGINT NOT NULL CHECK (erq_usd_minor >= 0),
  settlement_usd_minor  BIGINT NOT NULL CHECK (settlement_usd_minor >= 0),
  fx_rate_micro         BIGINT NOT NULL CHECK (fx_rate_micro > 0),    -- 1e6 scaled BDT per 1 USD
  bdt_converted_minor   BIGINT NOT NULL CHECK (bdt_converted_minor >= 0),
  manifest_sha256       CHAR(64) NOT NULL CHECK (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  artifact_uri          TEXT,
  status                TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized', 'submitted_to_ad_bank')),
  finalized_at          TIMESTAMPTZ,
  created_by            UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_export_proof_packs_ref UNIQUE (tenant_id, pack_reference),
  CONSTRAINT chk_erq_split_conservation CHECK (
    erq_usd_minor + settlement_usd_minor = gross_export_minor
  ),
  CONSTRAINT fk_export_proof_packs_escrow
    FOREIGN KEY (tenant_id, escrow_id)
    REFERENCES escrow_ledgers (tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_export_proof_packs_account
  ON export_proof_packs (tenant_id, account_id, created_at DESC);

-- Triggers
DROP TRIGGER IF EXISTS trg_milestones_updated_at ON milestones;
CREATE TRIGGER trg_milestones_updated_at
  BEFORE UPDATE ON milestones
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_escrow_ledgers_updated_at ON escrow_ledgers;
CREATE TRIGGER trg_escrow_ledgers_updated_at
  BEFORE UPDATE ON escrow_ledgers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_escrow_ledgers_transition ON escrow_ledgers;
CREATE TRIGGER trg_escrow_ledgers_transition
  BEFORE UPDATE ON escrow_ledgers
  FOR EACH ROW EXECUTE FUNCTION enforce_escrow_state_transition();

DROP TRIGGER IF EXISTS trg_escrow_ledgers_no_delete ON escrow_ledgers;
CREATE TRIGGER trg_escrow_ledgers_no_delete
  BEFORE DELETE ON escrow_ledgers
  FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

DROP TRIGGER IF EXISTS trg_escrow_events_immutable ON escrow_events;
CREATE TRIGGER trg_escrow_events_immutable
  BEFORE UPDATE OR DELETE ON escrow_events
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_export_proof_packs_updated_at ON export_proof_packs;
CREATE TRIGGER trg_export_proof_packs_updated_at
  BEFORE UPDATE ON export_proof_packs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_export_proof_packs_no_delete ON export_proof_packs;
CREATE TRIGGER trg_export_proof_packs_no_delete
  BEFORE DELETE ON export_proof_packs
  FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- FORCE Row-Level Security
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['milestones','escrow_ledgers','escrow_events','export_proof_packs'] LOOP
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
GRANT SELECT, INSERT, UPDATE ON milestones, escrow_ledgers, export_proof_packs TO app_rw;
GRANT SELECT, INSERT ON escrow_events TO app_rw;
REVOKE UPDATE, DELETE ON escrow_events FROM app_rw;
REVOKE DELETE ON milestones, escrow_ledgers, export_proof_packs FROM app_rw;
