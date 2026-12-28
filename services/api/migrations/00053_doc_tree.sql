-- +goose Up
-- One tree for documents and Drive files (plan, stage 3). Folders are drive_folders; a document
-- sits in a folder (folder_id) or under another document (parent_id). Who may do what is
-- decided by doc_level() and nothing else: listings, search, file downloads and every change.
--
-- Levels: 0 none, 1 view, 2 comment, 3 edit, 4 manage. Rules, in order:
--   * an item inside a trashed folder is closed until the folder is restored;
--   * the owner of the item manages it;
--   * an explicit deny on the item or any folder above it closes it (deny wins);
--   * otherwise the highest of: owning a folder above it, grants on it or above it (to the
--     user, one of their departments or their company role), and the general access, which
--     is open to the company only while the item and every folder above it are 'workspace'.
-- Company owners and admins get no shortcut into restricted items.

ALTER TABLE drive_folders
    ADD COLUMN visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('workspace', 'private')),
    ADD COLUMN trashed_at TIMESTAMPTZ;
ALTER TABLE files
    ADD COLUMN visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('workspace', 'private')),
    ADD COLUMN trashed_at TIMESTAMPTZ;
ALTER TABLE documents ADD COLUMN folder_id TEXT REFERENCES drive_folders(id) ON DELETE CASCADE;
CREATE INDEX idx_documents_folder ON documents(tenant_id, folder_id);
-- Documents archived before this migration are now in the trash; give them the full 30 days.
UPDATE documents SET archived_at = now() WHERE archived_at IS NOT NULL;

-- +goose StatementBegin
CREATE FUNCTION doc_chain(p_kind TEXT, p_id TEXT)
RETURNS TABLE (kind TEXT, id TEXT, name TEXT, owner_id TEXT, visibility TEXT, trashed BOOLEAN, depth INT)
LANGUAGE sql STABLE AS $$
WITH RECURSIVE chain(kind, id, name, owner_id, visibility, trashed, depth, up_kind, up_id) AS (
    SELECT 'folder'::text, f.id, f.name, f.owner_id, f.visibility, f.trashed_at IS NOT NULL, 0,
           CASE WHEN f.parent_id IS NOT NULL THEN 'folder' END, f.parent_id
      FROM drive_folders f WHERE p_kind = 'folder' AND f.id = p_id
    UNION ALL
    SELECT 'document', d.id, d.title, d.created_by, d.visibility, d.archived_at IS NOT NULL, 0,
           CASE WHEN d.parent_id IS NOT NULL THEN 'document' WHEN d.folder_id IS NOT NULL THEN 'folder' END,
           COALESCE(d.parent_id, d.folder_id)
      FROM documents d WHERE p_kind = 'document' AND d.id = p_id
    UNION ALL
    SELECT 'file', f.id, f.filename, f.owner_id, f.visibility, f.trashed_at IS NOT NULL, 0,
           CASE WHEN f.folder_id IS NOT NULL THEN 'folder' END, f.folder_id
      FROM files f WHERE p_kind = 'file' AND f.id = p_id
    UNION ALL
    SELECT n.kind, n.id, n.name, n.owner_id, n.visibility, n.trashed, c.depth + 1, n.up_kind, n.up_id
      FROM chain c
      CROSS JOIN LATERAL (
          SELECT 'folder'::text AS kind, f.id, f.name, f.owner_id, f.visibility, f.trashed_at IS NOT NULL AS trashed,
                 CASE WHEN f.parent_id IS NOT NULL THEN 'folder' END AS up_kind, f.parent_id AS up_id
            FROM drive_folders f WHERE c.up_kind = 'folder' AND f.id = c.up_id
          UNION ALL
          SELECT 'document', d.id, d.title, d.created_by, d.visibility, d.archived_at IS NOT NULL,
                 CASE WHEN d.parent_id IS NOT NULL THEN 'document' WHEN d.folder_id IS NOT NULL THEN 'folder' END,
                 COALESCE(d.parent_id, d.folder_id)
            FROM documents d WHERE c.up_kind = 'document' AND d.id = c.up_id
      ) n
     WHERE c.depth < 64
)
SELECT kind, id, name, owner_id, visibility, trashed, depth FROM chain
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION doc_grant_level(action TEXT) RETURNS INT LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE action WHEN 'view' THEN 1 WHEN 'read' THEN 1 WHEN 'comment' THEN 2
                       WHEN 'edit' THEN 3 WHEN 'write' THEN 3 WHEN 'manage' THEN 4 WHEN '*' THEN 4 ELSE 0 END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION doc_level(p_kind TEXT, p_id TEXT, p_user TEXT, p_role TEXT) RETURNS INT
LANGUAGE sql STABLE AS $$
WITH c AS (SELECT * FROM doc_chain(p_kind, p_id)),
g AS (
    SELECT rp.effect, doc_grant_level(rp.action) AS lvl
      FROM c JOIN resource_permissions rp
        ON rp.resource_type = CASE c.kind WHEN 'folder' THEN 'drive_folder' ELSE c.kind END
       AND rp.resource_id = c.id
     WHERE (rp.subject_type = 'user' AND rp.subject_id = p_user)
        OR (rp.subject_type = 'role' AND rp.subject_id = p_role)
        OR (rp.subject_type = 'department' AND EXISTS (
               SELECT 1 FROM department_members dm WHERE dm.department_id = rp.subject_id AND dm.user_id = p_user))
)
SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM c) THEN 0
    WHEN EXISTS (SELECT 1 FROM c WHERE depth > 0 AND trashed) THEN 0
    WHEN EXISTS (SELECT 1 FROM c WHERE depth = 0 AND owner_id = p_user) THEN 4
    WHEN EXISTS (SELECT 1 FROM g WHERE effect = 'deny') THEN 0
    ELSE GREATEST(
        CASE WHEN EXISTS (SELECT 1 FROM c WHERE owner_id = p_user) THEN 4 ELSE 0 END,
        COALESCE((SELECT max(lvl) FROM g WHERE effect = 'allow'), 0),
        CASE WHEN NOT EXISTS (SELECT 1 FROM c WHERE visibility <> 'workspace') THEN
            CASE p_role WHEN 'OWNER' THEN 4 WHEN 'ADMIN' THEN 4 WHEN 'MEMBER' THEN 3 WHEN 'GUEST' THEN 1 ELSE 0 END
        ELSE 0 END)
END
$$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION doc_level(TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION doc_grant_level(TEXT);
DROP FUNCTION doc_chain(TEXT, TEXT);
DROP INDEX idx_documents_folder;
ALTER TABLE documents DROP COLUMN folder_id;
ALTER TABLE files DROP COLUMN trashed_at, DROP COLUMN visibility;
ALTER TABLE drive_folders DROP COLUMN trashed_at, DROP COLUMN visibility;
