-- +goose Up
-- Digital archive (hồ sơ số hóa). Named archive_* because `records` is the Base module's table.
CREATE TABLE archive_counters (
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    year      INT  NOT NULL,
    n         INT  NOT NULL DEFAULT 0,
    PRIMARY KEY (tenant_id, year)
);

CREATE TABLE archive_records (
    id                    TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id             TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code                  TEXT NOT NULL,
    title                 TEXT NOT NULL,
    category              TEXT NOT NULL CHECK (category IN ('phap_ly','hop_dong','nhan_su','tai_chinh','du_an')),
    department            TEXT NOT NULL DEFAULT '',
    security_level        TEXT NOT NULL DEFAULT 'internal' CHECK (security_level IN ('public','internal','confidential')),
    retention_period      TEXT NOT NULL DEFAULT '5_years' CHECK (retention_period IN ('1_year','5_years','10_years','permanent')),
    file_name             TEXT NOT NULL DEFAULT '',
    file_id               TEXT,
    has_digital_signature BOOLEAN NOT NULL DEFAULT false,
    signed_by             TEXT,
    signed_at             TIMESTAMPTZ,
    box_number            TEXT,
    description           TEXT NOT NULL DEFAULT '',
    created_by            TEXT NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at            TIMESTAMPTZ,
    UNIQUE (tenant_id, code)
);
CREATE INDEX idx_archive_records_tenant ON archive_records(tenant_id, created_at DESC);

-- Same isolation policy as 00027 (that migration only covered tables that existed then).
ALTER TABLE archive_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE archive_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON archive_counters
  USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE archive_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE archive_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON archive_records
  USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true));

-- +goose Down
DROP TABLE archive_records;
DROP TABLE archive_counters;
