package docs

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

type store struct{ db *pgxpool.Pool }

type Space struct {
	ID        string
	TenantID  string
	Name      string
	Icon      *string
	CreatedBy string
	CreatedAt time.Time
}

type Document struct {
	ID          string
	TenantID    string
	SpaceID     *string
	ParentID    *string
	FolderID    *string
	Title       string
	Icon        *string
	Visibility  string
	ContentText string
	CreatedBy   string
	ArchivedAt  *time.Time
	CreatedAt   time.Time
	UpdatedAt   time.Time
}

func (s *store) createSpace(ctx context.Context, tenantID, name string, icon *string, by string) (Space, error) {
	sp := Space{ID: id.New(), TenantID: tenantID, Name: name, Icon: icon, CreatedBy: by}
	err := s.db.QueryRow(ctx,
		`INSERT INTO wiki_spaces (id, tenant_id, name, icon, created_by)
		 VALUES ($1,$2,$3,$4,$5) RETURNING created_at`,
		sp.ID, tenantID, name, icon, by).Scan(&sp.CreatedAt)
	return sp, err
}

func (s *store) listSpaces(ctx context.Context, tenantID string) ([]Space, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, tenant_id, name, icon, created_by, created_at
		 FROM wiki_spaces WHERE tenant_id = $1 ORDER BY created_at`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Space
	for rows.Next() {
		var sp Space
		if err := rows.Scan(&sp.ID, &sp.TenantID, &sp.Name, &sp.Icon, &sp.CreatedBy, &sp.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, sp)
	}
	return out, rows.Err()
}

const docCols = `id, tenant_id, wiki_space_id, parent_id, folder_id, title, icon, visibility,
	content_text, created_by, archived_at, created_at, updated_at`

func scanDoc(row pgx.Row) (Document, error) {
	var d Document
	err := row.Scan(&d.ID, &d.TenantID, &d.SpaceID, &d.ParentID, &d.FolderID, &d.Title, &d.Icon, &d.Visibility,
		&d.ContentText, &d.CreatedBy, &d.ArchivedAt, &d.CreatedAt, &d.UpdatedAt)
	return d, err
}

func (s *store) createDocument(ctx context.Context, d Document) (Document, error) {
	d.ID = id.New()
	if d.Title == "" {
		d.Title = "Untitled"
	}
	if d.Visibility == "" {
		d.Visibility = "workspace"
	}
	row := s.db.QueryRow(ctx,
		`INSERT INTO documents (id, tenant_id, wiki_space_id, parent_id, folder_id, title, icon, visibility, created_by)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		 RETURNING `+docCols,
		d.ID, d.TenantID, d.SpaceID, d.ParentID, d.FolderID, d.Title, d.Icon, d.Visibility, d.CreatedBy)
	return scanDoc(row)
}

func (s *store) documentByID(ctx context.Context, tenantID, docID string) (Document, error) {
	d, err := scanDoc(s.db.QueryRow(ctx,
		`SELECT `+docCols+` FROM documents WHERE id = $1 AND tenant_id = $2`, docID, tenantID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Document{}, apperr.NotFound
	}
	return d, err
}

// listDocuments returns every non-archived document in a space (spaceID != "")
// or every top-level personal doc (spaceID == ""). The caller builds the tree
// from parent_id.
func (s *store) listDocuments(ctx context.Context, tenantID, spaceID string) ([]Document, error) {
	var rows pgx.Rows
	var err error
	if spaceID != "" {
		rows, err = s.db.Query(ctx,
			`SELECT `+docCols+` FROM documents
			 WHERE tenant_id = $1 AND wiki_space_id = $2 AND archived_at IS NULL
			 ORDER BY parent_id NULLS FIRST, title`, tenantID, spaceID)
	} else {
		rows, err = s.db.Query(ctx,
			`SELECT `+docCols+` FROM documents
			 WHERE tenant_id = $1 AND wiki_space_id IS NULL AND archived_at IS NULL
			 ORDER BY parent_id NULLS FIRST, title`, tenantID)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Document
	for rows.Next() {
		d, err := scanDoc(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *store) updateMeta(ctx context.Context, tenantID, docID, title string, icon *string, visibility string) (Document, error) {
	row := s.db.QueryRow(ctx,
		`UPDATE documents SET title = $3, icon = $4, visibility = $5, updated_at = now()
		 WHERE id = $1 AND tenant_id = $2
		 RETURNING `+docCols, docID, tenantID, title, icon, visibility)
	d, err := scanDoc(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return Document{}, apperr.NotFound
	}
	return d, err
}

// saveContent replaces the flattened text (for search) and appends a new Yjs
// snapshot in one transaction.
func (s *store) saveContent(ctx context.Context, tenantID, docID, text string, ydoc []byte, savedBy string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	ct, err := tx.Exec(ctx,
		`UPDATE documents SET content_text = $3, updated_at = now()
		 WHERE id = $1 AND tenant_id = $2`, docID, tenantID, text)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	if len(ydoc) > 0 {
		if _, err := tx.Exec(ctx,
			`INSERT INTO document_versions (id, document_id, tenant_id, ydoc_state, saved_by)
			 VALUES ($1,$2,$3,$4,$5)`,
			id.New(), docID, tenantID, ydoc, savedBy); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// saveYdocOnly appends a Yjs snapshot without touching content_text (used by
// the realtime sidecar, which does not extract plain text).
func (s *store) saveYdocOnly(ctx context.Context, tenantID, docID string, ydoc []byte, savedBy string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	ct, err := tx.Exec(ctx,
		`UPDATE documents SET updated_at = now() WHERE id = $1 AND tenant_id = $2`, docID, tenantID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO document_versions (id, document_id, tenant_id, ydoc_state, saved_by)
		 VALUES ($1,$2,$3,$4,$5)`, id.New(), docID, tenantID, ydoc, savedBy); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *store) latestYdoc(ctx context.Context, tenantID, docID string) ([]byte, error) {
	var b []byte
	err := s.db.QueryRow(ctx,
		`SELECT ydoc_state FROM document_versions
		 WHERE document_id = $1 AND tenant_id = $2
		 ORDER BY created_at DESC LIMIT 1`, docID, tenantID).Scan(&b)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return b, err
}

func (s *store) archive(ctx context.Context, tenantID, docID string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE documents SET archived_at = now() WHERE id = $1 AND tenant_id = $2 AND archived_at IS NULL`,
		docID, tenantID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

// grant sets one person's level on the document, replacing the level they had (a deny stays).
func (s *store) grant(ctx context.Context, tenantID, docID, subjectID, level string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx,
		`DELETE FROM resource_permissions WHERE tenant_id = $1 AND subject_type = 'user' AND subject_id = $2
		   AND resource_type = 'document' AND resource_id = $3 AND effect = 'allow'`,
		tenantID, subjectID, docID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO resource_permissions
		   (id, tenant_id, subject_type, subject_id, resource_type, resource_id, action, effect)
		 VALUES ($1,$2,'user',$3,'document',$4,$5,'allow')
		 ON CONFLICT (tenant_id, subject_type, subject_id, resource_type, resource_id, action) DO NOTHING`,
		id.New(), tenantID, subjectID, docID, level); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *store) versions(ctx context.Context, tenantID, docID string) ([]Version, error) {
	rows, err := s.db.Query(ctx,
		`SELECT v.id, v.saved_by, COALESCE(u.display_name, ''), v.created_at
		   FROM document_versions v LEFT JOIN users u ON u.id = v.saved_by
		  WHERE v.document_id = $1 AND v.tenant_id = $2
		  ORDER BY v.created_at DESC LIMIT 100`, docID, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Version{}
	for rows.Next() {
		var v Version
		if err := rows.Scan(&v.ID, &v.SavedBy, &v.SavedName, &v.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *store) versionState(ctx context.Context, tenantID, docID, versionID string) ([]byte, error) {
	var b []byte
	err := s.db.QueryRow(ctx,
		`SELECT ydoc_state FROM document_versions WHERE id = $1 AND document_id = $2 AND tenant_id = $3`,
		versionID, docID, tenantID).Scan(&b)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apperr.NotFound
	}
	return b, err
}

type SearchHit struct {
	Document
	Rank float32
}

func (s *store) search(ctx context.Context, tenantID, userID, role, query string, limit int) ([]SearchHit, error) {
	rows, err := s.db.Query(ctx,
		`SELECT `+docCols+`, ts_rank(tsv, websearch_to_tsquery('simple', $2)) AS rank
		   FROM documents
		  WHERE tenant_id = $1 AND archived_at IS NULL
		    AND tsv @@ websearch_to_tsquery('simple', $2)
		    AND doc_level('document', id, $3, $4) > 0
		  ORDER BY rank DESC LIMIT $5`, tenantID, query, userID, role, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []SearchHit
	for rows.Next() {
		var h SearchHit
		if err := rows.Scan(&h.ID, &h.TenantID, &h.SpaceID, &h.ParentID, &h.FolderID, &h.Title, &h.Icon,
			&h.Visibility, &h.ContentText, &h.CreatedBy, &h.ArchivedAt, &h.CreatedAt, &h.UpdatedAt,
			&h.Rank); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

// activeRole returns the user's role in the tenant, or NotFound when they are not an active member.
func (s *store) activeRole(ctx context.Context, tenantID, userID string) (string, error) {
	var role string
	err := s.db.QueryRow(ctx,
		`SELECT role FROM memberships WHERE tenant_id = $1 AND user_id = $2 AND status = 'active'`, tenantID, userID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.NotFound
	}
	if err != nil {
		return "", apperr.Internal.WithCause(err)
	}
	return role, nil
}
