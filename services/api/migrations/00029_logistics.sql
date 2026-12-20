-- +goose Up
-- Logistics: shipments + tracking events, fleet, hubs, incidents. All rows are tenant-scoped (RLS).
CREATE TABLE logistics_counters (
    tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    n         INT NOT NULL DEFAULT 0
);

CREATE TABLE logistics_shipments (
    id             TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id      TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    tracking_code  TEXT NOT NULL,
    origin         TEXT NOT NULL,
    destination    TEXT NOT NULL,
    sender_name    TEXT NOT NULL DEFAULT '',
    receiver_name  TEXT NOT NULL,
    receiver_phone TEXT NOT NULL DEFAULT '',
    package_type   TEXT NOT NULL DEFAULT '',
    weight_kg      NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (weight_kg >= 0),
    cod_amount     BIGINT NOT NULL DEFAULT 0 CHECK (cod_amount >= 0),
    status         TEXT NOT NULL DEFAULT 'pending_pickup'
                   CHECK (status IN ('pending_pickup','in_transit','out_for_delivery','delivered','incident')),
    current_hub    TEXT NOT NULL DEFAULT '',
    eta            TIMESTAMPTZ,
    driver_name    TEXT NOT NULL DEFAULT '',
    driver_phone   TEXT NOT NULL DEFAULT '',
    created_by     TEXT NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, tracking_code)
);
CREATE INDEX idx_logistics_shipments_tenant ON logistics_shipments(tenant_id, created_at DESC);

CREATE TABLE logistics_events (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    shipment_id TEXT NOT NULL REFERENCES logistics_shipments(id) ON DELETE CASCADE,
    status      TEXT NOT NULL CHECK (status IN ('pending_pickup','in_transit','out_for_delivery','delivered','incident')),
    location    TEXT NOT NULL DEFAULT '',
    note        TEXT NOT NULL DEFAULT '',
    created_by  TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_logistics_events_shipment ON logistics_events(shipment_id, created_at);

CREATE TABLE logistics_vehicles (
    id             TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id      TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    plate_number   TEXT NOT NULL,
    vehicle_type   TEXT NOT NULL DEFAULT '',
    capacity_tons  NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (capacity_tons >= 0),
    driver_name    TEXT NOT NULL DEFAULT '',
    driver_phone   TEXT NOT NULL DEFAULT '',
    current_route  TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('active','available','maintenance')),
    fuel_percent   INT NOT NULL DEFAULT 100 CHECK (fuel_percent BETWEEN 0 AND 100),
    last_check_in  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, plate_number)
);

CREATE TABLE logistics_hubs (
    id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    code             TEXT NOT NULL,
    province         TEXT NOT NULL DEFAULT '',
    address          TEXT NOT NULL DEFAULT '',
    area_sqm         INT NOT NULL DEFAULT 0 CHECK (area_sqm >= 0),
    capacity_pallets INT NOT NULL DEFAULT 0 CHECK (capacity_pallets >= 0),
    used_pallets     INT NOT NULL DEFAULT 0 CHECK (used_pallets >= 0),
    manager_name     TEXT NOT NULL DEFAULT '',
    phone            TEXT NOT NULL DEFAULT '',
    active_trucks    INT NOT NULL DEFAULT 0 CHECK (active_trucks >= 0),
    UNIQUE (tenant_id, code)
);

CREATE TABLE logistics_incidents (
    id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id         TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    shipment_id       TEXT REFERENCES logistics_shipments(id) ON DELETE SET NULL,
    tracking_code     TEXT NOT NULL,
    issue_type        TEXT NOT NULL CHECK (issue_type IN ('hu_hong','that_lac','khach_tu_choi','cham_giao_thoi_tiet')),
    description       TEXT NOT NULL DEFAULT '',
    compensation_vnd  BIGINT NOT NULL DEFAULT 0 CHECK (compensation_vnd >= 0),
    status            TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval','approved','resolved')),
    created_by        TEXT NOT NULL,
    approved_by       TEXT,
    reported_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_logistics_incidents_tenant ON logistics_incidents(tenant_id, reported_at DESC);

-- +goose StatementBegin
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['logistics_counters','logistics_shipments','logistics_events','logistics_vehicles','logistics_hubs','logistics_incidents']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
      WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))$p$, t);
  END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP TABLE logistics_incidents;
DROP TABLE logistics_hubs;
DROP TABLE logistics_vehicles;
DROP TABLE logistics_events;
DROP TABLE logistics_shipments;
DROP TABLE logistics_counters;
