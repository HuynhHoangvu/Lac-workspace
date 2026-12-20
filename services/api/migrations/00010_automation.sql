-- +goose Up
-- Automation engine (blueprint §28-29): trigger -> [condition | action]* ->
-- run. Step config and run logs are JSONB; steps are ordered by `position`.

CREATE TABLE automations (
    id             TEXT PRIMARY KEY,
    tenant_id      TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    trigger_type   TEXT NOT NULL CHECK (trigger_type IN (
                     'event', 'schedule', 'webhook')),
    -- event:    { "event_type": "record.created" }
    -- schedule: { "every_minutes": 15 }
    -- webhook:  {}   (fired via POST /automations/{id}/trigger)
    trigger_config JSONB NOT NULL DEFAULT '{}',
    status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
    created_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
    last_run_at    TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_automations_tenant ON automations(tenant_id);
CREATE INDEX idx_automations_sched
    ON automations(trigger_type, status) WHERE trigger_type = 'schedule';

CREATE TABLE automation_steps (
    id            TEXT PRIMARY KEY,
    automation_id TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    position      INT NOT NULL,
    kind          TEXT NOT NULL CHECK (kind IN ('condition','action')),
    -- condition: { "field": "event.stage", "op": "eq", "value": "s1" }
    -- action:    { "type": "send_message", ...type-specific... }
    config        JSONB NOT NULL DEFAULT '{}',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_automation_steps_auto ON automation_steps(automation_id, position);

CREATE TABLE automation_runs (
    id            TEXT PRIMARY KEY,
    automation_id TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    status        TEXT NOT NULL DEFAULT 'running'
                    CHECK (status IN ('running','success','failed','skipped')),
    trigger_data  JSONB NOT NULL DEFAULT '{}',
    log           JSONB NOT NULL DEFAULT '[]',
    error         TEXT,
    started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at   TIMESTAMPTZ
);
CREATE INDEX idx_automation_runs_auto ON automation_runs(automation_id, started_at DESC);

-- +goose Down
DROP TABLE automation_runs;
DROP TABLE automation_steps;
DROP TABLE automations;
