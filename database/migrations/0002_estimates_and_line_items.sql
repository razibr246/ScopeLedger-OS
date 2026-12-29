-- =============================================================================
-- Migration 0002: Account-Bound Estimates & Line Items
-- Engine: PostgreSQL 18+
-- Invariants:
--   - All monetary values stored in BIGINT minor units (zero float rounding)
--   - Lifecycle strictly enforced: draft -> sent -> accepted | rejected
--   - No hard deletes (trigger + policy + REVOKE DELETE)
--   - Idempotent creation via (tenant_id, idempotency_key) UNIQUE constraint
-- Idempotent: Safe to re-run
-- =============================================================================

-- 1. Estimates
CREATE TABLE IF NOT EXISTS estimates (
  tenant_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  account_id          UUID NOT NULL,
  project_id          UUID,
  estimate_number     TEXT NOT NULL CHECK (length(trim(estimate_number)) > 0),
  title               TEXT NOT NULL CHECK (length(trim(title)) > 0),
  notes               TEXT,
  status              TEXT NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'sent', 'accepted', 'rejected')),
  currency            CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  subtotal_minor      BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
  discount_minor      BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  tax_minor           BIGINT NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
  total_minor         BIGINT NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
  valid_until         DATE,
  idempotency_key     TEXT CHECK (idempotency_key IS NULL OR length(trim(idempotency_key)) > 0),
  created_by          UUID,
  sent_at             TIMESTAMPTZ,
  decided_at          TIMESTAMPTZ,
  decision_reason     TEXT,
  archived_at         TIMESTAMPTZ,
  version             INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT uq_estimates_tenant_number UNIQUE (tenant_id, estimate_number),
  CONSTRAINT uq_estimates_tenant_idempotency UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT chk_estimates_total_math CHECK (
    total_minor = subtotal_minor - discount_minor + tax_minor
    AND discount_minor <= subtotal_minor
  ),
  CONSTRAINT chk_estimates_sent_ts CHECK (
    (status = 'draft' AND sent_at IS NULL)
    OR (status IN ('sent', 'accepted', 'rejected') AND sent_at IS NOT NULL)
  ),
  CONSTRAINT chk_estimates_decided_ts CHECK (
    (status IN ('draft', 'sent') AND decided_at IS NULL)
    OR (status IN ('accepted', 'rejected') AND decided_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_estimates_tenant_account_status
  ON estimates (tenant_id, account_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_estimates_tenant_project
  ON estimates (tenant_id, project_id)
  WHERE project_id IS NOT NULL;

-- 2. Estimate Line Items (composite FK guarantees same tenant_id)
CREATE TABLE IF NOT EXISTS estimate_line_items (
  tenant_id           UUID NOT NULL,
  id                  UUID NOT NULL DEFAULT gen_random_uuid(),
  estimate_id         UUID NOT NULL,
  position            INT NOT NULL DEFAULT 0 CHECK (position >= 0),
  description         TEXT NOT NULL CHECK (length(trim(description)) > 0),
  unit_label          TEXT NOT NULL DEFAULT 'unit',
  quantity_milli      BIGINT NOT NULL CHECK (quantity_milli > 0),      -- 1000 = 1.000
  unit_price_minor    BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  tax_rate_bps        INT NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  line_subtotal_minor BIGINT NOT NULL CHECK (line_subtotal_minor >= 0),
  line_tax_minor      BIGINT NOT NULL CHECK (line_tax_minor >= 0),
  line_total_minor    BIGINT NOT NULL CHECK (line_total_minor >= 0),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT fk_estimate_line_items_estimate
    FOREIGN KEY (tenant_id, estimate_id)
    REFERENCES estimates (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_estimate_line_items_total CHECK (
    line_total_minor = line_subtotal_minor + line_tax_minor
  )
);

CREATE INDEX IF NOT EXISTS idx_estimate_line_items_estimate
  ON estimate_line_items (tenant_id, estimate_id, position ASC);

-- 3. Strict lifecycle transition enforcement (draft -> sent -> accepted | rejected)
CREATE OR REPLACE FUNCTION enforce_estimate_lifecycle()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    -- Only draft estimates allow commercial field edits
    IF OLD.status <> 'draft' AND (
      NEW.subtotal_minor <> OLD.subtotal_minor OR
      NEW.discount_minor <> OLD.discount_minor OR
      NEW.tax_minor <> OLD.tax_minor OR
      NEW.total_minor <> OLD.total_minor OR
      NEW.currency <> OLD.currency OR
      NEW.account_id <> OLD.account_id
    ) THEN
      RAISE EXCEPTION 'Cannot modify financial fields of estimate % in status %', OLD.id, OLD.status
        USING ERRCODE = 'P0001';
    END IF;
    NEW.version = OLD.version + 1;
    RETURN NEW;
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'sent' THEN
    NEW.sent_at = COALESCE(NEW.sent_at, NOW());
  ELSIF OLD.status = 'sent' AND NEW.status IN ('accepted', 'rejected') THEN
    NEW.decided_at = COALESCE(NEW.decided_at, NOW());
  ELSE
    RAISE EXCEPTION 'Invalid estimate status transition: % -> % (estimate %)', OLD.status, NEW.status, OLD.id
      USING ERRCODE = 'P0001';
  END IF;

  NEW.version = OLD.version + 1;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_estimates_updated_at ON estimates;
CREATE TRIGGER trg_estimates_updated_at
  BEFORE UPDATE ON estimates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_estimates_lifecycle ON estimates;
CREATE TRIGGER trg_estimates_lifecycle
  BEFORE UPDATE ON estimates
  FOR EACH ROW EXECUTE FUNCTION enforce_estimate_lifecycle();

DROP TRIGGER IF EXISTS trg_estimates_no_delete ON estimates;
CREATE TRIGGER trg_estimates_no_delete
  BEFORE DELETE ON estimates
  FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

DROP TRIGGER IF EXISTS trg_estimate_line_items_updated_at ON estimate_line_items;
CREATE TRIGGER trg_estimate_line_items_updated_at
  BEFORE UPDATE ON estimate_line_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_estimate_line_items_no_delete ON estimate_line_items;
CREATE TRIGGER trg_estimate_line_items_no_delete
  BEFORE DELETE ON estimate_line_items
  FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- 4. FORCE Row-Level Security (fail-closed, no DELETE policy)
ALTER TABLE estimates ENABLE ROW LEVEL SECURITY;
ALTER TABLE estimates FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS estimates_select_tenant ON estimates;
CREATE POLICY estimates_select_tenant ON estimates
  FOR SELECT
  TO app_rw
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS estimates_insert_tenant ON estimates;
CREATE POLICY estimates_insert_tenant ON estimates
  FOR INSERT
  TO app_rw
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS estimates_update_tenant ON estimates;
CREATE POLICY estimates_update_tenant ON estimates
  FOR UPDATE
  TO app_rw
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE estimate_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE estimate_line_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS estimate_line_items_select_tenant ON estimate_line_items;
CREATE POLICY estimate_line_items_select_tenant ON estimate_line_items
  FOR SELECT
  TO app_rw
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS estimate_line_items_insert_tenant ON estimate_line_items;
CREATE POLICY estimate_line_items_insert_tenant ON estimate_line_items
  FOR INSERT
  TO app_rw
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS estimate_line_items_update_tenant ON estimate_line_items;
CREATE POLICY estimate_line_items_update_tenant ON estimate_line_items
  FOR UPDATE
  TO app_rw
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 5. Least-privilege grants (explicitly NO DELETE)
REVOKE DELETE ON estimates FROM app_rw;
REVOKE DELETE ON estimate_line_items FROM app_rw;
GRANT SELECT, INSERT, UPDATE ON estimates TO app_rw;
GRANT SELECT, INSERT, UPDATE ON estimate_line_items TO app_rw;
