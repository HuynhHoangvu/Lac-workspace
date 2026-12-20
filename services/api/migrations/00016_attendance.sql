-- +goose Up
-- Attendance: geofenced clock in/out. Server decides inside_zone; outside a
-- zone a photo + reason are mandatory and the record waits for review.

CREATE TABLE attendance_zones (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    lat         DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
    lng         DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
    radius_m    INT NOT NULL CHECK (radius_m BETWEEN 20 AND 5000),
    active      BOOLEAN NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_attendance_zones_tenant ON attendance_zones(tenant_id);

CREATE TABLE attendance_records (
    id           TEXT PRIMARY KEY,
    tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK (kind IN ('in', 'out')),
    at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    lat          DOUBLE PRECISION NOT NULL,
    lng          DOUBLE PRECISION NOT NULL,
    accuracy_m   DOUBLE PRECISION NOT NULL DEFAULT 0,
    zone_id      TEXT REFERENCES attendance_zones(id) ON DELETE SET NULL,
    distance_m   DOUBLE PRECISION,
    inside_zone  BOOLEAN NOT NULL,
    photo_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
    reason       TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'pending', 'approved', 'rejected')),
    reviewed_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at  TIMESTAMPTZ,
    review_note  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_attendance_records_user ON attendance_records(tenant_id, user_id, at DESC);
CREATE INDEX idx_attendance_records_pending ON attendance_records(tenant_id) WHERE status = 'pending';

-- +goose Down
DROP TABLE attendance_records;
DROP TABLE attendance_zones;
