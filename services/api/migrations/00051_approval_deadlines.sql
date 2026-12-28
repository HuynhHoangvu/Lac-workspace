-- +goose Up
-- Deadlines, overdue reminders and escalation for approvals, plus the time a request was decided
-- (for the processing-time report) and two more timeline actions.
ALTER TABLE approval_definitions ADD COLUMN sla_hours INT NOT NULL DEFAULT 0 CHECK (sla_hours BETWEEN 0 AND 720);
ALTER TABLE approval_requests
    ADD COLUMN due_at       TIMESTAMPTZ,
    ADD COLUMN decided_at   TIMESTAMPTZ,
    ADD COLUMN reminded_at  TIMESTAMPTZ,
    ADD COLUMN escalated_at TIMESTAMPTZ;
UPDATE approval_requests SET decided_at = updated_at WHERE status <> 'pending';
CREATE INDEX idx_approval_requests_due ON approval_requests (due_at) WHERE status = 'pending' AND due_at IS NOT NULL;
ALTER TABLE approval_timeline DROP CONSTRAINT IF EXISTS approval_timeline_action_check;
ALTER TABLE approval_timeline ADD CONSTRAINT approval_timeline_action_check
    CHECK (action IN ('submit', 'approve', 'reject', 'cancel', 'comment', 'remind', 'escalate', 'change'));

-- +goose Down
DROP INDEX IF EXISTS idx_approval_requests_due;
ALTER TABLE approval_requests DROP COLUMN due_at, DROP COLUMN decided_at, DROP COLUMN reminded_at, DROP COLUMN escalated_at;
ALTER TABLE approval_definitions DROP COLUMN sla_hours;
DELETE FROM approval_timeline WHERE action IN ('remind', 'escalate', 'change');
ALTER TABLE approval_timeline DROP CONSTRAINT IF EXISTS approval_timeline_action_check;
ALTER TABLE approval_timeline ADD CONSTRAINT approval_timeline_action_check
    CHECK (action IN ('submit', 'approve', 'reject', 'cancel', 'comment'));
