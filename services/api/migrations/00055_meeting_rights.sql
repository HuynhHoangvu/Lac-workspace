-- +goose Up
-- Who may do what in a video meeting: room rules set by the host, and what each person was given.
ALTER TABLE meetings
    ADD COLUMN listen_only     BOOLEAN NOT NULL DEFAULT false, -- only hosts and people they allow may speak
    ADD COLUMN share_host_only BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN waiting_room    BOOLEAN NOT NULL DEFAULT false, -- a host lets each person in
    ADD COLUMN locked          BOOLEAN NOT NULL DEFAULT false; -- nobody new gets in; ends when the room empties

CREATE TABLE meeting_people (
    meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    cohost     BOOLEAN NOT NULL DEFAULT false, -- kept from one session to the next, the rest is per session
    may_speak  BOOLEAN NOT NULL DEFAULT false,
    door       TEXT NOT NULL DEFAULT '' CHECK (door IN ('', 'waiting', 'admitted', 'removed')),
    asked_at   TIMESTAMPTZ, -- last knock; someone who stops knocking has left
    hand_at    TIMESTAMPTZ, -- hand raised since
    PRIMARY KEY (meeting_id, user_id)
);

ALTER TABLE meeting_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_people FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON meeting_people
    USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
    WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true));

-- +goose Down
DROP TABLE meeting_people;
ALTER TABLE meetings DROP COLUMN listen_only, DROP COLUMN share_host_only, DROP COLUMN waiting_room, DROP COLUMN locked;
