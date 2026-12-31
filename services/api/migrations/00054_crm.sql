-- +goose Up
-- CRM: customers, the deals being worked on, what to do next, and one activity log that later
-- modules (orders, stock, invoices) reuse. Money is whole dong in BIGINT.
--
-- Who may see a customer and all of its deals is decided by the customer's owner (internal/crm/
-- access.go). deals.owner_id follows the customer while the deal is open and then stays with the
-- person who closed it, so handing a customer over never rewrites past sales figures.

ALTER TABLE tenant_settings ADD COLUMN crm JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE crm_roles (
    tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('seller', 'lead', 'viewer')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE crm_stages (
    id         TEXT PRIMARY KEY,
    tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    color      TEXT NOT NULL DEFAULT 'blue',
    kind       TEXT NOT NULL DEFAULT 'open' CHECK (kind IN ('open', 'won')),
    position   INT  NOT NULL DEFAULT 0
);
CREATE INDEX crm_stages_tenant ON crm_stages(tenant_id, position);
CREATE UNIQUE INDEX crm_stages_one_won ON crm_stages(tenant_id) WHERE kind = 'won';

CREATE TABLE crm_customers (
    id         TEXT PRIMARY KEY,
    tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL DEFAULT 'company' CHECK (kind IN ('company', 'person')),
    name       TEXT NOT NULL,
    phone      TEXT NOT NULL DEFAULT '',
    phone_norm TEXT NOT NULL DEFAULT '', -- digits only, 0 for +84; duplicates are looked up here
    email      TEXT NOT NULL DEFAULT '',
    tax_code   TEXT NOT NULL DEFAULT '',
    address    TEXT NOT NULL DEFAULT '',
    source     TEXT NOT NULL DEFAULT '',
    owner_id   TEXT REFERENCES users(id) ON DELETE SET NULL, -- NULL: waiting for a lead to hand it out
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    version    INT NOT NULL DEFAULT 1
);
CREATE INDEX crm_customers_owner ON crm_customers(tenant_id, owner_id) WHERE deleted_at IS NULL;
CREATE INDEX crm_customers_phone ON crm_customers(tenant_id, phone_norm) WHERE phone_norm <> '';

CREATE TABLE crm_contacts (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id TEXT NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    title       TEXT NOT NULL DEFAULT '',
    phone       TEXT NOT NULL DEFAULT '',
    email       TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX crm_contacts_customer ON crm_contacts(customer_id, created_at);

CREATE TABLE crm_deals (
    id               TEXT PRIMARY KEY,
    tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id      TEXT NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
    stage_id         TEXT NOT NULL REFERENCES crm_stages(id),
    title            TEXT NOT NULL DEFAULT '',
    value            BIGINT NOT NULL DEFAULT 0 CHECK (value >= 0),
    owner_id         TEXT REFERENCES users(id) ON DELETE SET NULL,
    expected_close   DATE,
    position         DOUBLE PRECISION NOT NULL DEFAULT 0,
    stage_since      TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    won_at           TIMESTAMPTZ,
    lost_at          TIMESTAMPTZ,
    lost_reason      TEXT NOT NULL DEFAULT '',
    created_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    version          INT NOT NULL DEFAULT 1,
    CHECK (won_at IS NULL OR lost_at IS NULL)
);
CREATE INDEX crm_deals_board ON crm_deals(tenant_id, stage_id, position) WHERE lost_at IS NULL;
CREATE INDEX crm_deals_customer ON crm_deals(customer_id);
CREATE INDEX crm_deals_won ON crm_deals(tenant_id, won_at) WHERE won_at IS NOT NULL;
CREATE INDEX crm_deals_lost ON crm_deals(tenant_id, lost_at) WHERE lost_at IS NOT NULL;

CREATE TABLE crm_tasks (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    deal_id     TEXT NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    due_on      DATE NOT NULL,
    due_time    TIME, -- NULL: any time that day
    done_at     TIMESTAMPTZ,
    reminded_at TIMESTAMPTZ,
    created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX crm_tasks_deal ON crm_tasks(deal_id, due_on) WHERE done_at IS NULL;
CREATE INDEX crm_tasks_assignee ON crm_tasks(tenant_id, assignee_id, due_on) WHERE done_at IS NULL;
CREATE INDEX crm_tasks_remind ON crm_tasks(due_on) WHERE done_at IS NULL AND reminded_at IS NULL;

CREATE TABLE crm_targets (
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    month     TEXT NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
    amount    BIGINT NOT NULL CHECK (amount >= 0),
    PRIMARY KEY (tenant_id, month, user_id)
);

CREATE TABLE record_activities (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    record_type TEXT NOT NULL,
    record_id   TEXT NOT NULL,
    actor_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
    kind        TEXT NOT NULL, -- note, call, file, or event (written by the system)
    body        TEXT NOT NULL,
    file_id     TEXT REFERENCES files(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX record_activities_record ON record_activities(tenant_id, record_type, record_id, created_at DESC);

-- +goose StatementBegin
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['crm_roles','crm_stages','crm_customers','crm_contacts','crm_deals','crm_tasks','crm_targets','record_activities'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
      WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))$p$, t);
  END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP TABLE record_activities, crm_targets, crm_tasks, crm_deals, crm_contacts, crm_customers, crm_stages, crm_roles;
ALTER TABLE tenant_settings DROP COLUMN crm;
