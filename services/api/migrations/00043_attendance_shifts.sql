-- +goose Up
-- Shifts (company default when dept_id is NULL, else per department), public holidays,
-- how a record was made (tap, auto on app open, office QR) and the per-company QR signing key.
CREATE TABLE attendance_shifts (
    id         TEXT PRIMARY KEY,
    tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    dept_id    TEXT REFERENCES departments(id) ON DELETE CASCADE,
    name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    start_min  INT NOT NULL CHECK (start_min BETWEEN 0 AND 1439),
    end_min    INT NOT NULL CHECK (end_min BETWEEN 1 AND 1440),
    grace_min  INT NOT NULL DEFAULT 0 CHECK (grace_min BETWEEN 0 AND 240),
    weekdays   INT[] NOT NULL DEFAULT '{1,2,3,4,5}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_min > start_min)
);
CREATE UNIQUE INDEX uq_attendance_shifts_dept ON attendance_shifts(tenant_id, COALESCE(dept_id, ''));

CREATE TABLE attendance_holidays (
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    day       DATE NOT NULL,
    name      TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    PRIMARY KEY (tenant_id, day)
);

CREATE TABLE attendance_qr_keys (
    tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    secret    TEXT NOT NULL
);

ALTER TABLE attendance_records ADD COLUMN source TEXT NOT NULL DEFAULT 'tap' CHECK (source IN ('tap', 'auto', 'qr'));
-- A QR code is valid for one minute; one person cannot use the same code twice.
ALTER TABLE attendance_records ADD COLUMN qr_slot BIGINT;
CREATE UNIQUE INDEX uq_attendance_records_qr ON attendance_records(tenant_id, user_id, qr_slot) WHERE qr_slot IS NOT NULL;

-- +goose StatementBegin
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['attendance_shifts', 'attendance_holidays', 'attendance_qr_keys'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
      WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))$p$, t);
  END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP INDEX uq_attendance_records_qr;
ALTER TABLE attendance_records DROP COLUMN qr_slot;
ALTER TABLE attendance_records DROP COLUMN source;
DROP TABLE attendance_qr_keys;
DROP TABLE attendance_holidays;
DROP TABLE attendance_shifts;
