// Package doclib is the single "Tài liệu" screen's API: one tree of folders, documents and Drive
// files, with sharing, moving and a trash. The data stays in the docs and files tables; every
// decision goes through doc_level (shared/doctree).
package doclib

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/doctree"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
)

// TrashDays is how long an item stays in the trash before it is deleted for good.
const TrashDays = 30

type module struct {
	db      *pgxpool.Pool
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(db *pgxpool.Pool, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{db: db, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "doclib" }

func (m *module) Routes(r chi.Router) {
	r.Route("/doc-tree", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("docs"))
		g.Get("/", m.list)
		g.Get("/recent", m.recent)
		g.Get("/folders", m.folders)
		g.Get("/trash", m.trash)
		g.Post("/{kind}/{id}/move", m.move)
		g.Post("/{kind}/{id}/trash", m.toTrash)
		g.Post("/{kind}/{id}/restore", m.restore)
		g.Delete("/{kind}/{id}", m.purge)
		g.Get("/{kind}/{id}/access", m.access)
		g.Put("/{kind}/{id}/access", m.share)
		g.Put("/{kind}/{id}/visibility", m.visibility)
	})
}

// The table, trash column and resource_permissions type of each kind.
var kinds = map[string]struct{ table, trash, rtype string }{
	"folder":   {"drive_folders", "trashed_at", "drive_folder"},
	"document": {"documents", "archived_at", "document"},
	"file":     {"files", "trashed_at", "file"},
}

type item struct {
	Kind        string     `json:"kind"`
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	ParentID    *string    `json:"parent_id"`
	FolderID    *string    `json:"folder_id"`
	Visibility  string     `json:"visibility"`
	OwnerID     *string    `json:"owner_id"`
	OwnerName   string     `json:"owner_name"`
	UpdatedAt   time.Time  `json:"updated_at"`
	SizeBytes   int64      `json:"size_bytes"`
	ContentType string     `json:"content_type"`
	TrashedAt   *time.Time `json:"trashed_at"`
	MyAccess    string     `json:"my_access"`
}

// itemsSQL lists every item of the workspace with the caller's level ($1 tenant, $2 user,
// $3 role). root_folder is the folder a document's top page sits in, so sub-pages list with it.
const itemsSQL = `
WITH RECURSIVE droot AS (
    SELECT id, folder_id AS root_folder FROM documents WHERE tenant_id = $1 AND parent_id IS NULL
    UNION ALL
    SELECT d.id, r.root_folder FROM documents d JOIN droot r ON d.parent_id = r.id
), items AS (
    SELECT 'folder'::text AS kind, f.id, f.name, NULL::text AS parent_id, f.parent_id AS folder_id,
           f.parent_id AS root_folder, f.visibility, f.owner_id, f.updated_at, 0::bigint AS size_bytes,
           ''::text AS content_type, f.trashed_at
      FROM drive_folders f WHERE f.tenant_id = $1
    UNION ALL
    SELECT 'document', d.id, d.title, d.parent_id, d.folder_id, r.root_folder, d.visibility, d.created_by,
           d.updated_at, 0, '', d.archived_at
      FROM documents d JOIN droot r ON r.id = d.id WHERE d.tenant_id = $1
    UNION ALL
    SELECT 'file', f.id, f.filename, NULL, f.folder_id, f.folder_id, f.visibility, f.owner_id,
           COALESCE(f.updated_at, f.created_at), f.size_bytes, f.content_type, f.trashed_at
      FROM files f WHERE f.tenant_id = $1 AND f.in_drive AND f.status = 'ready'
)
SELECT * FROM (
    SELECT i.kind, i.id, i.name, i.parent_id, i.folder_id, i.visibility, i.owner_id,
           COALESCE(u.display_name, ''), i.updated_at, i.size_bytes, i.content_type, i.trashed_at,
           doc_level(i.kind, i.id, $2, $3) AS lvl
      FROM items i LEFT JOIN users u ON u.id = i.owner_id
     WHERE `

func (m *module) query(ctx context.Context, where, tail string, minLevel int, args ...any) ([]item, error) {
	t, _ := reqctx.TenantFrom(ctx)
	all := append([]any{t.ID, reqctx.UserID(ctx), t.Role}, args...)
	rows, err := m.db.Query(ctx, itemsSQL+where+`) x WHERE lvl >= `+strconv.Itoa(minLevel)+` `+tail, all...)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	defer rows.Close()
	out := []item{}
	for rows.Next() {
		var it item
		var lvl int
		if err := rows.Scan(&it.Kind, &it.ID, &it.Name, &it.ParentID, &it.FolderID, &it.Visibility, &it.OwnerID,
			&it.OwnerName, &it.UpdatedAt, &it.SizeBytes, &it.ContentType, &it.TrashedAt, &lvl); err != nil {
			return nil, apperr.Internal.WithCause(err)
		}
		it.MyAccess = doctree.Names[lvl]
		out = append(out, it)
	}
	if err := rows.Err(); err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	return out, nil
}

type crumb struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

func (m *module) list(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	folder := r.URL.Query().Get("folder_id")
	var folderArg *string
	crumbs := []crumb{}
	myAccess := "edit" // the top level: every member may add there (guests are refused on create)
	if folder != "" {
		lvl, err := doctree.Require(ctx, m.db, "folder", folder, doctree.View)
		if err != nil {
			httpx.Fail(w, r, err)
			return
		}
		myAccess = doctree.Names[lvl]
		folderArg = &folder
		rows, err := m.db.Query(ctx, `SELECT id, name FROM doc_chain('folder', $1) ORDER BY depth DESC`, folder)
		if err != nil {
			httpx.Fail(w, r, apperr.Internal.WithCause(err))
			return
		}
		for rows.Next() {
			var c crumb
			if err := rows.Scan(&c.ID, &c.Name); err != nil {
				rows.Close()
				httpx.Fail(w, r, apperr.Internal.WithCause(err))
				return
			}
			crumbs = append(crumbs, c)
		}
		rows.Close()
	}
	items, err := m.query(ctx, `i.trashed_at IS NULL AND i.root_folder IS NOT DISTINCT FROM $4::text`,
		`ORDER BY kind <> 'folder', lower(name)`, doctree.View, folderArg)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{"items": items, "breadcrumbs": crumbs, "my_access": myAccess})
}

func (m *module) recent(w http.ResponseWriter, r *http.Request) {
	items, err := m.query(r.Context(), `i.trashed_at IS NULL AND i.kind <> 'folder'`,
		`ORDER BY updated_at DESC LIMIT 30`, doctree.View)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, items)
}

// folders lists the folders the caller may put things in (the "move to" picker).
func (m *module) folders(w http.ResponseWriter, r *http.Request) {
	items, err := m.query(r.Context(), `i.trashed_at IS NULL AND i.kind = 'folder'`, `ORDER BY lower(name)`, doctree.Edit)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, items)
}

// trash lists what the caller may restore. Anything older than TrashDays goes first.
// shortcut: the purge runs when someone opens the trash, not on a timer; add a ticker if the
// trash should empty itself in workspaces where nobody opens it.
func (m *module) trash(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	tid := reqctx.TenantID(ctx)
	for _, k := range kinds {
		if _, err := m.db.Exec(ctx, `DELETE FROM `+k.table+` WHERE tenant_id = $1 AND `+k.trash+` < now() - make_interval(days => $2)`,
			tid, TrashDays); err != nil {
			httpx.Fail(w, r, apperr.Internal.WithCause(err))
			return
		}
	}
	items, err := m.query(ctx, `i.trashed_at IS NOT NULL`, `ORDER BY trashed_at DESC`, doctree.Manage)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{"items": items, "keep_days": TrashDays})
}

// target reads {kind}/{id} from the path and checks the caller's level on it.
func (m *module) target(r *http.Request, min int) (kind, id string, err error) {
	kind, id = chi.URLParam(r, "kind"), chi.URLParam(r, "id")
	if _, ok := kinds[kind]; !ok {
		return "", "", apperr.NotFound
	}
	_, err = doctree.Require(r.Context(), m.db, kind, id, min)
	return kind, id, err
}

func (m *module) exec(r *http.Request, sql string, args ...any) error {
	ct, err := m.db.Exec(r.Context(), sql, args...)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (m *module) move(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	kind, itemID, err := m.target(r, doctree.Manage)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in struct {
		FolderID string `json:"folder_id" validate:"omitempty,max=128"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var dest *string
	if in.FolderID != "" {
		if _, err := doctree.Require(ctx, m.db, "folder", in.FolderID, doctree.Edit); err != nil {
			httpx.Fail(w, r, err)
			return
		}
		if kind == "folder" {
			var loop bool
			if err := m.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM doc_chain('folder', $1) WHERE id = $2)`,
				in.FolderID, itemID).Scan(&loop); err != nil {
				httpx.Fail(w, r, apperr.Internal.WithCause(err))
				return
			}
			if loop {
				httpx.Fail(w, r, apperr.Validation.WithFields(map[string]any{"folder_id": "không chuyển thư mục vào chính nó"}))
				return
			}
		}
		dest = &in.FolderID
	}
	tid := reqctx.TenantID(ctx)
	switch kind {
	case "folder":
		err = m.exec(r, `UPDATE drive_folders SET parent_id = $3, updated_at = now() WHERE id = $1 AND tenant_id = $2`, itemID, tid, dest)
	case "document":
		err = m.exec(r, `UPDATE documents SET folder_id = $3, parent_id = NULL, updated_at = now() WHERE id = $1 AND tenant_id = $2`, itemID, tid, dest)
	default:
		err = m.exec(r, `UPDATE files SET folder_id = $3, updated_at = now() WHERE id = $1 AND tenant_id = $2`, itemID, tid, dest)
	}
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (m *module) toTrash(w http.ResponseWriter, r *http.Request) {
	kind, itemID, err := m.target(r, doctree.Manage)
	if err == nil {
		k := kinds[kind]
		err = m.exec(r, `UPDATE `+k.table+` SET `+k.trash+` = now() WHERE id = $1 AND tenant_id = $2 AND `+k.trash+` IS NULL`,
			itemID, reqctx.TenantID(r.Context()))
	}
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (m *module) restore(w http.ResponseWriter, r *http.Request) {
	kind, itemID, err := m.target(r, doctree.Manage)
	if err == nil {
		k := kinds[kind]
		err = m.exec(r, `UPDATE `+k.table+` SET `+k.trash+` = NULL WHERE id = $1 AND tenant_id = $2 AND `+k.trash+` IS NOT NULL`,
			itemID, reqctx.TenantID(r.Context()))
	}
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// purge deletes an item for good. Only from the trash, so one click cannot lose work.
func (m *module) purge(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	kind, itemID, err := m.target(r, doctree.Manage)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	tid := reqctx.TenantID(ctx)
	if kind == "folder" && ownership.RequireAdmin(ctx) != nil {
		// Deleting a folder deletes what is inside it; other people's work needs an admin.
		var others bool
		err := m.db.QueryRow(ctx, `WITH RECURSIVE t AS (
		    SELECT id, owner_id FROM drive_folders WHERE id = $1 AND tenant_id = $2
		    UNION SELECT c.id, c.owner_id FROM drive_folders c JOIN t ON c.parent_id = t.id)
		  SELECT EXISTS (SELECT 1 FROM t WHERE owner_id <> $3)
		      OR EXISTS (SELECT 1 FROM files f JOIN t ON f.folder_id = t.id WHERE f.owner_id <> $3)
		      OR EXISTS (SELECT 1 FROM documents d JOIN t ON d.folder_id = t.id WHERE d.created_by <> $3)`,
			itemID, tid, reqctx.UserID(ctx)).Scan(&others)
		if err != nil {
			httpx.Fail(w, r, apperr.Internal.WithCause(err))
			return
		}
		if others {
			httpx.Fail(w, r, apperr.Forbidden.WithMessage("Thư mục đang có nội dung của người khác, hãy nhờ quản trị viên xóa hẳn"))
			return
		}
	}
	k := kinds[kind]
	if err := m.exec(r, `DELETE FROM `+k.table+` WHERE id = $1 AND tenant_id = $2 AND `+k.trash+` IS NOT NULL`, itemID, tid); err != nil {
		if errors.Is(err, apperr.NotFound) {
			err = apperr.Conflict.WithMessage("Chỉ xóa hẳn được mục đang ở thùng rác")
		}
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

type grantDTO struct {
	SubjectType string `json:"subject_type"`
	SubjectID   string `json:"subject_id"`
	Name        string `json:"name"`
	Level       string `json:"level"`
	Effect      string `json:"effect"`
	// FromKind/FromID/FromName: the folder or page above that the grant comes from (empty = here).
	FromKind string `json:"from_kind,omitempty"`
	FromID   string `json:"from_id,omitempty"`
	FromName string `json:"from_name,omitempty"`
}

func (m *module) access(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	kind, itemID, err := m.target(r, doctree.View)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	lvl, err := doctree.Level(ctx, m.db, kind, itemID)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var vis, ownerID, ownerName string
	var restrictedAbove bool
	if err := m.db.QueryRow(ctx, `SELECT c.visibility, COALESCE(c.owner_id, ''), COALESCE(u.display_name, ''),
	        EXISTS (SELECT 1 FROM doc_chain($1, $2) a WHERE a.depth > 0 AND a.visibility <> 'workspace')
	      FROM doc_chain($1, $2) c LEFT JOIN users u ON u.id = c.owner_id WHERE c.depth = 0`, kind, itemID).
		Scan(&vis, &ownerID, &ownerName, &restrictedAbove); err != nil {
		httpx.Fail(w, r, apperr.Internal.WithCause(err))
		return
	}
	rows, err := m.db.Query(ctx, `
	    SELECT rp.subject_type, rp.subject_id,
	           COALESCE(CASE rp.subject_type WHEN 'user' THEN (SELECT display_name FROM users WHERE id = rp.subject_id)
	                                         WHEN 'department' THEN (SELECT name FROM departments WHERE id = rp.subject_id)
	                                         ELSE rp.subject_id END, ''),
	           doc_grant_level(rp.action), rp.effect, c.depth, c.kind, c.id, c.name
	      FROM doc_chain($1, $2) c JOIN resource_permissions rp
	        ON rp.resource_type = CASE c.kind WHEN 'folder' THEN 'drive_folder' ELSE c.kind END AND rp.resource_id = c.id
	     ORDER BY c.depth, rp.created_at`, kind, itemID)
	if err != nil {
		httpx.Fail(w, r, apperr.Internal.WithCause(err))
		return
	}
	defer rows.Close()
	grants := []grantDTO{}
	for rows.Next() {
		var g grantDTO
		var lv, depth int
		var ck, cid, cname string
		if err := rows.Scan(&g.SubjectType, &g.SubjectID, &g.Name, &lv, &g.Effect, &depth, &ck, &cid, &cname); err != nil {
			httpx.Fail(w, r, apperr.Internal.WithCause(err))
			return
		}
		g.Level = doctree.Names[lv]
		if depth > 0 {
			g.FromKind, g.FromID, g.FromName = ck, cid, cname
		}
		grants = append(grants, g)
	}
	if err := rows.Err(); err != nil {
		httpx.Fail(w, r, apperr.Internal.WithCause(err))
		return
	}
	httpx.OK(w, map[string]any{
		"visibility": vis, "restricted_above": restrictedAbove, "my_access": doctree.Names[lvl],
		"owner": map[string]string{"id": ownerID, "name": ownerName}, "grants": grants,
	})
}

// share sets (or, with an empty level, removes) one person's or one department's level here.
// Children inherit it. A deny set by an admin is left alone.
func (m *module) share(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	kind, itemID, err := m.target(r, doctree.Manage)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in struct {
		SubjectType string `json:"subject_type" validate:"required,oneof=user department"`
		SubjectID   string `json:"subject_id" validate:"required,max=128"`
		Level       string `json:"level" validate:"omitempty,oneof=view comment edit manage"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	tid := reqctx.TenantID(ctx)
	check := `SELECT EXISTS (SELECT 1 FROM memberships WHERE tenant_id = $1 AND user_id = $2 AND status = 'active')`
	if in.SubjectType == "department" {
		check = `SELECT EXISTS (SELECT 1 FROM departments WHERE tenant_id = $1 AND id = $2)`
	}
	var ok bool
	if err := m.db.QueryRow(ctx, check, tid, in.SubjectID).Scan(&ok); err != nil {
		httpx.Fail(w, r, apperr.Internal.WithCause(err))
		return
	}
	if !ok {
		httpx.Fail(w, r, apperr.Validation.WithFields(map[string]any{"subject_id": "không thuộc công ty"}))
		return
	}
	rtype := kinds[kind].rtype
	tx, err := m.db.Begin(ctx)
	if err != nil {
		httpx.Fail(w, r, apperr.Internal.WithCause(err))
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `DELETE FROM resource_permissions WHERE tenant_id = $1 AND subject_type = $2 AND subject_id = $3
	      AND resource_type = $4 AND resource_id = $5 AND effect = 'allow'`, tid, in.SubjectType, in.SubjectID, rtype, itemID); err != nil {
		httpx.Fail(w, r, apperr.Internal.WithCause(err))
		return
	}
	if in.Level != "" {
		if _, err := tx.Exec(ctx, `INSERT INTO resource_permissions
		      (id, tenant_id, subject_type, subject_id, resource_type, resource_id, action, effect)
		      VALUES ($1, $2, $3, $4, $5, $6, $7, 'allow') ON CONFLICT DO NOTHING`,
			id.New(), tid, in.SubjectType, in.SubjectID, rtype, itemID, in.Level); err != nil {
			httpx.Fail(w, r, apperr.Internal.WithCause(err))
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		httpx.Fail(w, r, apperr.Internal.WithCause(err))
		return
	}
	httpx.NoContent(w)
}

// visibility opens the item to the whole company ('workspace') or restricts it to the people it is
// shared with ('private'). Restricting a folder restricts everything inside it.
func (m *module) visibility(w http.ResponseWriter, r *http.Request) {
	kind, itemID, err := m.target(r, doctree.Manage)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in struct {
		Visibility string `json:"visibility" validate:"required,oneof=workspace private"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := m.exec(r, `UPDATE `+kinds[kind].table+` SET visibility = $3, updated_at = now() WHERE id = $1 AND tenant_id = $2`,
		itemID, reqctx.TenantID(r.Context()), in.Visibility); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}
