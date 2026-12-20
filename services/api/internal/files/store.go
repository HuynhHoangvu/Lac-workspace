package files

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
)

type store struct{ db *pgxpool.Pool }

type File struct {
	ID          string
	TenantID    string
	OwnerID     string
	FolderID    *string
	StorageKey  string
	Filename    string
	ContentType string
	SizeBytes   int64
	Status      string
	CreatedAt   time.Time
	UpdatedAt   time.Time
}

type Folder struct {
	ID        string
	TenantID  string
	ParentID  *string
	OwnerID   string
	Name      string
	CreatedAt time.Time
	UpdatedAt time.Time
}

type DriveStats struct {
	TotalFiles int64
	TotalBytes int64
}

func (s *store) create(ctx context.Context, f File) error {
	const q = `INSERT INTO files
	  (id, tenant_id, owner_id, folder_id, storage_key, filename, content_type, size_bytes, status)
	  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending')`
	_, err := s.db.Exec(ctx, q,
		f.ID, f.TenantID, f.OwnerID, f.FolderID, f.StorageKey, f.Filename, f.ContentType, f.SizeBytes)
	return err
}

func (s *store) get(ctx context.Context, tenantID, id string) (File, error) {
	const q = `SELECT id, tenant_id, owner_id, folder_id, storage_key, filename, content_type,
	                  size_bytes, status, created_at, COALESCE(updated_at, created_at)
	           FROM files WHERE id = $1 AND tenant_id = $2`
	var f File
	err := s.db.QueryRow(ctx, q, id, tenantID).Scan(
		&f.ID, &f.TenantID, &f.OwnerID, &f.FolderID, &f.StorageKey, &f.Filename, &f.ContentType,
		&f.SizeBytes, &f.Status, &f.CreatedAt, &f.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return File{}, apperr.NotFound
	}
	return f, err
}

func (s *store) markReady(ctx context.Context, tenantID, id string, size int64) (File, error) {
	const q = `UPDATE files SET status = 'ready', size_bytes = $3, updated_at = now()
	           WHERE id = $1 AND tenant_id = $2
	           RETURNING id, tenant_id, owner_id, folder_id, storage_key, filename, content_type,
	                     size_bytes, status, created_at, updated_at`
	var f File
	err := s.db.QueryRow(ctx, q, id, tenantID, size).Scan(
		&f.ID, &f.TenantID, &f.OwnerID, &f.FolderID, &f.StorageKey, &f.Filename, &f.ContentType,
		&f.SizeBytes, &f.Status, &f.CreatedAt, &f.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return File{}, apperr.NotFound
	}
	return f, err
}

func (s *store) updateFile(ctx context.Context, tenantID, id string, filename *string, folderID *string, clearFolder bool) (File, error) {
	var sets []string
	args := []any{id, tenantID}
	idx := 3
	if filename != nil {
		sets = append(sets, "filename = $3")
		args = append(args, *filename)
		idx++
	}
	if clearFolder {
		sets = append(sets, "folder_id = NULL")
	} else if folderID != nil {
		sets = append(sets, "folder_id = $"+itoa(idx))
		args = append(args, *folderID)
	}
	sets = append(sets, "updated_at = now()")
	q := `UPDATE files SET ` + strings.Join(sets, ", ") + `
	      WHERE id = $1 AND tenant_id = $2
	      RETURNING id, tenant_id, owner_id, folder_id, storage_key, filename, content_type,
	                size_bytes, status, created_at, updated_at`
	var f File
	err := s.db.QueryRow(ctx, q, args...).Scan(
		&f.ID, &f.TenantID, &f.OwnerID, &f.FolderID, &f.StorageKey, &f.Filename, &f.ContentType,
		&f.SizeBytes, &f.Status, &f.CreatedAt, &f.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return File{}, apperr.NotFound
	}
	return f, err
}

func (s *store) deleteFile(ctx context.Context, tenantID, id string) error {
	res, err := s.db.Exec(ctx, `DELETE FROM files WHERE id = $1 AND tenant_id = $2`, id, tenantID)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) createFolder(ctx context.Context, fl Folder) (Folder, error) {
	const q = `INSERT INTO drive_folders (id, tenant_id, parent_id, owner_id, name)
	           VALUES ($1, $2, $3, $4, $5)
	           RETURNING id, tenant_id, parent_id, owner_id, name, created_at, updated_at`
	var out Folder
	err := s.db.QueryRow(ctx, q, fl.ID, fl.TenantID, fl.ParentID, fl.OwnerID, fl.Name).Scan(
		&out.ID, &out.TenantID, &out.ParentID, &out.OwnerID, &out.Name, &out.CreatedAt, &out.UpdatedAt)
	return out, err
}

func (s *store) getFolder(ctx context.Context, tenantID, id string) (Folder, error) {
	const q = `SELECT id, tenant_id, parent_id, owner_id, name, created_at, updated_at
	           FROM drive_folders WHERE id = $1 AND tenant_id = $2`
	var out Folder
	err := s.db.QueryRow(ctx, q, id, tenantID).Scan(
		&out.ID, &out.TenantID, &out.ParentID, &out.OwnerID, &out.Name, &out.CreatedAt, &out.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Folder{}, apperr.NotFound
	}
	return out, err
}

func (s *store) findFolderByName(ctx context.Context, tenantID string, parentID *string, name string) (Folder, error) {
	var q string
	var args []any
	if parentID == nil {
		q = `SELECT id, tenant_id, parent_id, owner_id, name, created_at, updated_at
		     FROM drive_folders WHERE tenant_id = $1 AND parent_id IS NULL AND lower(name) = lower($2) LIMIT 1`
		args = []any{tenantID, name}
	} else {
		q = `SELECT id, tenant_id, parent_id, owner_id, name, created_at, updated_at
		     FROM drive_folders WHERE tenant_id = $1 AND parent_id = $2 AND lower(name) = lower($3) LIMIT 1`
		args = []any{tenantID, *parentID, name}
	}
	var out Folder
	err := s.db.QueryRow(ctx, q, args...).Scan(
		&out.ID, &out.TenantID, &out.ParentID, &out.OwnerID, &out.Name, &out.CreatedAt, &out.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Folder{}, apperr.NotFound
	}
	return out, err
}

func (s *store) updateFolder(ctx context.Context, tenantID, id string, name *string, parentID *string, clearParent bool) (Folder, error) {
	var sets []string
	args := []any{id, tenantID}
	idx := 3
	if name != nil {
		sets = append(sets, "name = $3")
		args = append(args, *name)
		idx++
	}
	if clearParent {
		sets = append(sets, "parent_id = NULL")
	} else if parentID != nil {
		sets = append(sets, "parent_id = $"+itoa(idx))
		args = append(args, *parentID)
	}
	sets = append(sets, "updated_at = now()")
	q := `UPDATE drive_folders SET ` + strings.Join(sets, ", ") + `
	      WHERE id = $1 AND tenant_id = $2
	      RETURNING id, tenant_id, parent_id, owner_id, name, created_at, updated_at`
	var out Folder
	err := s.db.QueryRow(ctx, q, args...).Scan(
		&out.ID, &out.TenantID, &out.ParentID, &out.OwnerID, &out.Name, &out.CreatedAt, &out.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Folder{}, apperr.NotFound
	}
	return out, err
}

func (s *store) deleteFolder(ctx context.Context, tenantID, id string) error {
	res, err := s.db.Exec(ctx, `DELETE FROM drive_folders WHERE id = $1 AND tenant_id = $2`, id, tenantID)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) listFolders(ctx context.Context, tenantID string, parentID *string, search string) ([]Folder, error) {
	var q string
	var args []any
	if search != "" {
		q = `SELECT id, tenant_id, parent_id, owner_id, name, created_at, updated_at
		     FROM drive_folders
		     WHERE tenant_id = $1 AND name ILIKE $2
		     ORDER BY name ASC LIMIT 200`
		args = []any{tenantID, "%" + search + "%"}
	} else if parentID == nil {
		q = `SELECT id, tenant_id, parent_id, owner_id, name, created_at, updated_at
		     FROM drive_folders
		     WHERE tenant_id = $1 AND parent_id IS NULL
		     ORDER BY name ASC`
		args = []any{tenantID}
	} else {
		q = `SELECT id, tenant_id, parent_id, owner_id, name, created_at, updated_at
		     FROM drive_folders
		     WHERE tenant_id = $1 AND parent_id = $2
		     ORDER BY name ASC`
		args = []any{tenantID, *parentID}
	}
	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Folder
	for rows.Next() {
		var fl Folder
		if err := rows.Scan(&fl.ID, &fl.TenantID, &fl.ParentID, &fl.OwnerID, &fl.Name, &fl.CreatedAt, &fl.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, fl)
	}
	return out, rows.Err()
}

func (s *store) listFiles(ctx context.Context, tenantID string, folderID *string, search string) ([]File, error) {
	var q string
	var args []any
	if search != "" {
		q = `SELECT id, tenant_id, owner_id, folder_id, storage_key, filename, content_type,
		            size_bytes, status, created_at, COALESCE(updated_at, created_at)
		     FROM files
		     WHERE tenant_id = $1 AND status = 'ready' AND filename ILIKE $2
		     ORDER BY created_at DESC LIMIT 300`
		args = []any{tenantID, "%" + search + "%"}
	} else if folderID == nil {
		q = `SELECT id, tenant_id, owner_id, folder_id, storage_key, filename, content_type,
		            size_bytes, status, created_at, COALESCE(updated_at, created_at)
		     FROM files
		     WHERE tenant_id = $1 AND status = 'ready' AND folder_id IS NULL
		     ORDER BY created_at DESC`
		args = []any{tenantID}
	} else {
		q = `SELECT id, tenant_id, owner_id, folder_id, storage_key, filename, content_type,
		            size_bytes, status, created_at, COALESCE(updated_at, created_at)
		     FROM files
		     WHERE tenant_id = $1 AND status = 'ready' AND folder_id = $2
		     ORDER BY created_at DESC`
		args = []any{tenantID, *folderID}
	}
	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []File
	for rows.Next() {
		var f File
		if err := rows.Scan(&f.ID, &f.TenantID, &f.OwnerID, &f.FolderID, &f.StorageKey, &f.Filename,
			&f.ContentType, &f.SizeBytes, &f.Status, &f.CreatedAt, &f.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *store) stats(ctx context.Context, tenantID string) (DriveStats, error) {
	const q = `SELECT COUNT(*), COALESCE(SUM(size_bytes), 0)
	           FROM files WHERE tenant_id = $1 AND status = 'ready'`
	var st DriveStats
	err := s.db.QueryRow(ctx, q, tenantID).Scan(&st.TotalFiles, &st.TotalBytes)
	return st, err
}

func itoa(n int) string {
	if n == 3 {
		return "3"
	}
	if n == 4 {
		return "4"
	}
	return "5"
}
