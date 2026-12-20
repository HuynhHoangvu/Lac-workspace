-- +goose Up
-- Transactional outbox: an event is stored (in the same transaction as the data change when the
-- caller uses Bus.Enqueue) before any handler runs, and deleted once all handlers finished.
-- A sweeper re-dispatches rows left behind by a crash. Delivery is at-least-once.
CREATE TABLE outbox_events (
    id              TEXT PRIMARY KEY,
    event           JSONB NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','failed')),
    attempts        INT NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '1 minute',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_outbox_due ON outbox_events(next_attempt_at) WHERE status = 'pending';

-- A re-dispatched event must not create a second delivery for the same webhook.
CREATE UNIQUE INDEX uq_wh_deliveries_event ON webhook_deliveries(webhook_id, event_id);

-- Client-supplied id so a retried "send message" (flaky mobile network, double tap) is not duplicated.
ALTER TABLE messages ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX uq_messages_client ON messages(conversation_id, sender_id, client_id) WHERE client_id IS NOT NULL;

-- +goose Down
DROP INDEX uq_messages_client;
ALTER TABLE messages DROP COLUMN client_id;
DROP INDEX uq_wh_deliveries_event;
DROP TABLE outbox_events;
