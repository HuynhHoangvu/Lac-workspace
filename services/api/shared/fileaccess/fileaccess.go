// Package fileaccess decides who may open a file. A Drive file follows the document tree
// (shared/doctree: its folders, grants and general access); an attachment is visible to whoever
// may see the thing it is attached to. Every
// path that reads a file, or attaches an existing one, goes through Check. Attaching has to be
// checked too: otherwise sending someone else's file id to yourself would be a way to open it.
package fileaccess

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

// Querier is satisfied by *pgxpool.Pool and pgx.Tx.
type Querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Each branch repeats the read rule of the module that owns the object; keep them in step.
// Workspace admins get no shortcut into chats they are not part of.
// shortcut: the JSONB attachment branches scan the workspace's rows, add GIN indexes when those
// tables reach hundreds of thousands of rows.
const countVisible = `
SELECT count(*) FROM files f
WHERE f.tenant_id = $1 AND f.id = ANY($2) AND (
     f.owner_id = $3
  OR (f.in_drive AND doc_level('file', f.id, $3, $4) > 0)
  OR EXISTS (SELECT 1 FROM message_attachments a
             JOIN messages m ON m.id = a.message_id AND m.deleted_at IS NULL
             JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $3
             WHERE a.file_id = f.id)
  OR EXISTS (SELECT 1 FROM archive_records r
             WHERE r.tenant_id = $1 AND r.file_id = f.id
               AND (r.security_level = 'public'
                    OR (r.security_level = 'internal' AND $4 <> 'GUEST')
                    OR $4 IN ('OWNER','ADMIN')))
  OR ($4 IN ('OWNER','ADMIN') AND EXISTS (
             SELECT 1 FROM attendance_records r WHERE r.tenant_id = $1 AND r.photo_file_id = f.id))
  OR ($4 <> 'GUEST' AND (
             EXISTS (SELECT 1 FROM slides s WHERE s.tenant_id = $1 AND s.attachments @> jsonb_build_array(f.id))
          OR EXISTS (SELECT 1 FROM meegle_tasks t JOIN meegle_projects p ON p.id = t.project_id
                     WHERE t.tenant_id = $1 AND t.attachments @> jsonb_build_array(f.id)
                       AND ($4 IN ('OWNER','ADMIN') OR p.owner_id = $3
                            OR EXISTS (SELECT 1 FROM meegle_project_members m WHERE m.project_id = p.id AND m.user_id = $3)))))
)`

// Check returns apperr.NotFound (not Forbidden, so ids cannot be probed) unless the caller may open
// every one of these files.
func Check(ctx context.Context, q Querier, fileIDs ...string) error {
	want := map[string]struct{}{}
	for _, id := range fileIDs {
		want[id] = struct{}{}
	}
	if len(want) == 0 {
		return nil
	}
	t, _ := reqctx.TenantFrom(ctx)
	var n int
	if err := q.QueryRow(ctx, countVisible, t.ID, fileIDs, reqctx.UserID(ctx), t.Role).Scan(&n); err != nil {
		return apperr.Internal.WithCause(err)
	}
	if n != len(want) {
		return apperr.NotFound
	}
	return nil
}
