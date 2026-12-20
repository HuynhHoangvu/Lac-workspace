-- +goose Up
-- Private attachments (chat, records, attendance, mail...) used to show up in everyone's Drive,
-- because "no folder" was the only thing that told the two apart.
--   true  = a Drive file, visible to the workspace
--   false = an attachment, visible to whoever may see the thing it is attached to
--   NULL  = uploaded before this migration and not used anywhere: only its uploader sees it
ALTER TABLE files ADD COLUMN in_drive BOOLEAN;

UPDATE files SET in_drive = true WHERE folder_id IS NOT NULL;
UPDATE files f SET in_drive = false
 WHERE folder_id IS NULL AND (
       EXISTS (SELECT 1 FROM message_attachments a WHERE a.file_id = f.id)
    OR EXISTS (SELECT 1 FROM attendance_records r WHERE r.photo_file_id = f.id)
    OR EXISTS (SELECT 1 FROM archive_records r WHERE r.tenant_id = f.tenant_id AND r.file_id = f.id)
    OR EXISTS (SELECT 1 FROM webinars w WHERE w.recording_file_id = f.id)
    OR EXISTS (SELECT 1 FROM email_messages e WHERE e.tenant_id = f.tenant_id AND e.attachments @> jsonb_build_array(jsonb_build_object('id', f.id)))
    OR EXISTS (SELECT 1 FROM slides s WHERE s.tenant_id = f.tenant_id AND s.attachments @> jsonb_build_array(f.id))
    OR EXISTS (SELECT 1 FROM meegle_tasks t WHERE t.tenant_id = f.tenant_id AND t.attachments @> jsonb_build_array(f.id)));

CREATE INDEX idx_files_drive ON files(tenant_id, folder_id) WHERE in_drive;
CREATE INDEX idx_message_attachments_file ON message_attachments(file_id);

-- +goose Down
DROP INDEX idx_message_attachments_file;
DROP INDEX idx_files_drive;
ALTER TABLE files DROP COLUMN in_drive;
