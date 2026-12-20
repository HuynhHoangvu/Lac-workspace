-- +goose Up
-- Messenger (blueprint §11). Message ids are ULIDs, so ordering and keyset
-- pagination work off the primary key directly.

CREATE TABLE conversations (
    id           TEXT PRIMARY KEY,
    tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    type         TEXT NOT NULL CHECK (type IN ('DIRECT', 'GROUP', 'CHANNEL')),
    title        TEXT,                            -- null for DIRECT
    dm_key       TEXT,                            -- sorted "userA:userB" for DIRECT dedup
    created_by   TEXT NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    last_message_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_conversations_tenant ON conversations(tenant_id);
CREATE UNIQUE INDEX idx_conversations_dm ON conversations(tenant_id, dm_key) WHERE dm_key IS NOT NULL;

CREATE TABLE conversation_members (
    conversation_id       TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id               TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id             TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    role                  TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
    last_read_message_id  TEXT,
    muted                 BOOLEAN NOT NULL DEFAULT false,
    joined_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX idx_conv_members_user ON conversation_members(user_id);

CREATE TABLE messages (
    id                TEXT PRIMARY KEY,           -- ULID
    conversation_id   TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    tenant_id         TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sender_id         TEXT NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    parent_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
    type              TEXT NOT NULL DEFAULT 'TEXT'
                        CHECK (type IN ('TEXT', 'IMAGE', 'FILE', 'CODE', 'LINK', 'CARD', 'SYSTEM')),
    content           TEXT NOT NULL DEFAULT '',
    metadata          JSONB NOT NULL DEFAULT '{}',
    edited_at         TIMESTAMPTZ,
    deleted_at        TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_messages_conversation ON messages(conversation_id, id DESC);
CREATE INDEX idx_messages_thread ON messages(parent_message_id) WHERE parent_message_id IS NOT NULL;

CREATE TABLE message_attachments (
    message_id  TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    file_id     TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    PRIMARY KEY (message_id, file_id)
);

CREATE TABLE message_reactions (
    message_id  TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji       TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (message_id, user_id, emoji)
);

-- +goose Down
DROP TABLE message_reactions;
DROP TABLE message_attachments;
DROP TABLE messages;
DROP TABLE conversation_members;
DROP TABLE conversations;
