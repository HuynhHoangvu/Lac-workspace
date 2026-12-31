// Package files issues presigned upload/download URLs, manages Drive folders,
// and tracks file metadata (blueprint §21). Uploads go browser -> object storage
// directly; the API only signs URLs and records rows.
package files

import (
	"context"
	"errors"
	"path"
	"strings"
	"time"
	"unicode"

	"github.com/lark-platform/api/infrastructure/storage"
	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/doctree"
	"github.com/lark-platform/api/shared/fileaccess"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
)

const (
	uploadURLTTL   = 60 * time.Minute
	downloadURLTTL = 1 * time.Hour
	maxUploadBytes = 1 << 30 // 1 GiB
)

type Service struct {
	store   *store
	storage storage.Storage
}

type PendingUpload struct {
	File      File
	UploadURL string
	Method    string
}

type DriveListing struct {
	Folders     []Folder
	Files       []File
	Breadcrumbs []Folder
	Stats       DriveStats
}

// sanitize preserves readable Unicode characters (including Vietnamese diacritics)
// while stripping path separators, control characters, and OS-unsafe characters.
func sanitize(name string) string {
	// Normalize Windows-style backslashes before taking base name.
	clean := strings.ReplaceAll(strings.TrimSpace(name), "\\", "/")
	clean = path.Base(clean)

	var b strings.Builder
	for _, r := range clean {
		if unicode.IsControl(r) {
			continue
		}
		switch r {
		case '/', '\\', ':', '*', '?', '"', '<', '>', '|':
			b.WriteRune('_')
		default:
			b.WriteRune(r)
		}
	}
	out := strings.TrimSpace(b.String())
	if out == "" || out == "." || out == ".." {
		return "file"
	}
	runes := []rune(out)
	if len(runes) > 200 {
		out = string(runes[:200])
	}
	return out
}

func sanitizeFolderName(name string) string {
	out := sanitize(name)
	if out == "file" && strings.TrimSpace(name) == "" {
		return "Thư mục mới"
	}
	return out
}

// CreatePendingUpload records a pending file and returns a presigned PUT URL. With inDrive (or a
// folder) it is a Drive file that the workspace can see; otherwise it is an attachment, private to
// the uploader until it is attached to something.
func (s *Service) CreatePendingUpload(ctx context.Context, filename, contentType string, size int64, folderID string, inDrive bool) (PendingUpload, error) {
	if size <= 0 || size > maxUploadBytes {
		return PendingUpload{}, apperr.Validation.WithFields(map[string]any{"size_bytes": "1..1073741824"})
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	tenantID := reqctx.TenantID(ctx)
	var fPtr *string
	if strings.TrimSpace(folderID) != "" {
		if _, err := doctree.Require(ctx, s.store.db, "folder", folderID, doctree.Edit); err != nil {
			return PendingUpload{}, err
		}
		fPtr = &folderID
		inDrive = true
	}
	if t, _ := reqctx.TenantFrom(ctx); inDrive && t.Role == "GUEST" {
		return PendingUpload{}, apperr.Forbidden
	}

	fid := id.New()
	safeName := sanitize(filename)
	key := path.Join(tenantID, fid, safeName)

	f := File{
		ID: fid, TenantID: tenantID, OwnerID: reqctx.UserID(ctx),
		FolderID: fPtr, InDrive: inDrive, StorageKey: key, Filename: safeName, ContentType: contentType,
		SizeBytes: size, Status: "pending",
	}
	if err := s.store.create(ctx, f); err != nil {
		return PendingUpload{}, apperr.Internal.WithCause(err)
	}
	url, err := s.storage.SignedPutURL(ctx, key, uploadURLTTL)
	if err != nil {
		return PendingUpload{}, apperr.Internal.WithCause(err)
	}
	return PendingUpload{File: f, UploadURL: url, Method: "PUT"}, nil
}

// Confirm marks a previously-created file as ready once the client has uploaded.
//
// The size argument is the client's claim and is ignored: a file becomes ready only if the object
// really exists in storage, and its size_bytes is the size storage reports (it feeds quota and
// billing). Only the uploader may confirm.
func (s *Service) Confirm(ctx context.Context, fileID string, _ int64) (File, error) {
	tid := reqctx.TenantID(ctx)
	f, err := s.store.get(ctx, tid, fileID)
	if err != nil {
		return File{}, err
	}
	if f.OwnerID != reqctx.UserID(ctx) {
		return File{}, apperr.NotFound
	}
	real, exists, err := s.storage.Stat(ctx, f.StorageKey)
	if err != nil {
		return File{}, apperr.Internal.WithCause(err)
	}
	if !exists {
		return File{}, apperr.Conflict.WithFields(map[string]any{"file": "not uploaded yet"})
	}
	if real <= 0 || real > maxUploadBytes {
		_ = s.storage.Delete(ctx, f.StorageKey)
		return File{}, apperr.Validation.WithFields(map[string]any{"size_bytes": "1..1073741824"})
	}
	return s.store.markReady(ctx, tid, fileID, real)
}

// Get returns metadata plus a fresh presigned download URL for a ready file.
func (s *Service) Get(ctx context.Context, fileID string) (File, string, error) {
	if err := fileaccess.Check(ctx, s.store.db, fileID); err != nil {
		return File{}, "", err
	}
	return s.Open(ctx, fileID)
}

// Open is Get for a module that has already checked that the caller may see the record the file is
// attached to.
func (s *Service) Open(ctx context.Context, fileID string) (File, string, error) {
	f, err := s.store.get(ctx, reqctx.TenantID(ctx), fileID)
	if err != nil {
		return File{}, "", err
	}
	var dl string
	if f.Status == "ready" {
		dl, err = s.storage.SignedGetURL(ctx, f.StorageKey, downloadURLTTL)
		if err != nil {
			return File{}, "", apperr.Internal.WithCause(err)
		}
	}
	return f, dl, nil
}

// AllReady reports whether all fileIDs are ready files that the caller may open (and so may attach).
func (s *Service) AllReady(ctx context.Context, fileIDs []string) (bool, error) {
	if err := fileaccess.Check(ctx, s.store.db, fileIDs...); err != nil {
		if errors.Is(err, apperr.NotFound) {
			return false, nil
		}
		return false, err
	}
	tenantID := reqctx.TenantID(ctx)
	for _, fid := range fileIDs {
		f, err := s.store.get(ctx, tenantID, fid)
		if err != nil || f.Status != "ready" {
			return false, nil
		}
	}
	return true, nil
}

// ListDrive returns folders, files, breadcrumbs, and storage stats for a folder (or root).
func (s *Service) ListDrive(ctx context.Context, folderID, search string) (DriveListing, error) {
	tenantID := reqctx.TenantID(ctx)
	var fPtr *string
	var breadcrumbs []Folder

	if strings.TrimSpace(folderID) != "" {
		if _, err := doctree.Require(ctx, s.store.db, "folder", folderID, doctree.View); err != nil {
			return DriveListing{}, err
		}
		fPtr = &folderID
		curID := folderID
		for depth := 0; depth < 25; depth++ {
			fl, err := s.store.getFolder(ctx, tenantID, curID)
			if err != nil {
				return DriveListing{}, err
			}
			breadcrumbs = append([]Folder{fl}, breadcrumbs...)
			if fl.ParentID == nil || *fl.ParentID == "" {
				break
			}
			curID = *fl.ParentID
		}
	}

	t, _ := reqctx.TenantFrom(ctx)
	folders, err := s.store.listFolders(ctx, tenantID, reqctx.UserID(ctx), t.Role, fPtr, strings.TrimSpace(search))
	if err != nil {
		return DriveListing{}, apperr.Internal.WithCause(err)
	}
	files, err := s.store.listFiles(ctx, tenantID, reqctx.UserID(ctx), t.Role, fPtr, strings.TrimSpace(search))
	if err != nil {
		return DriveListing{}, apperr.Internal.WithCause(err)
	}
	stats, err := s.store.stats(ctx, tenantID, reqctx.UserID(ctx), t.Role)
	if err != nil {
		return DriveListing{}, apperr.Internal.WithCause(err)
	}
	return DriveListing{
		Folders:     folders,
		Files:       files,
		Breadcrumbs: breadcrumbs,
		Stats:       stats,
	}, nil
}

func (s *Service) CreateFolder(ctx context.Context, parentID, name string) (Folder, error) {
	tenantID := reqctx.TenantID(ctx)
	var pPtr *string
	if strings.TrimSpace(parentID) != "" {
		if _, err := doctree.Require(ctx, s.store.db, "folder", parentID, doctree.Edit); err != nil {
			return Folder{}, err
		}
		pPtr = &parentID
	}
	fl := Folder{
		ID:       id.New(),
		TenantID: tenantID,
		ParentID: pPtr,
		OwnerID:  reqctx.UserID(ctx),
		Name:     sanitizeFolderName(name),
	}
	out, err := s.store.createFolder(ctx, fl)
	if err != nil {
		return Folder{}, apperr.Internal.WithCause(err)
	}
	return out, nil
}

// EnsureFolderPath finds or creates each segment sequentially under parentID,
// returning the leaf folder. Used for drag-and-drop folder tree uploads.
func (s *Service) EnsureFolderPath(ctx context.Context, parentID string, segments []string) (Folder, error) {
	tenantID := reqctx.TenantID(ctx)
	var curParent *string
	if strings.TrimSpace(parentID) != "" {
		if _, err := doctree.Require(ctx, s.store.db, "folder", parentID, doctree.Edit); err != nil {
			return Folder{}, err
		}
		fl, err := s.store.getFolder(ctx, tenantID, parentID)
		if err != nil {
			return Folder{}, err
		}
		curParent = &fl.ID
	}

	var leaf Folder
	for i, seg := range segments {
		if i >= 20 {
			return Folder{}, apperr.Validation.WithFields(map[string]any{"path_segments": "max 20 levels"})
		}
		clean := sanitizeFolderName(seg)
		existing, err := s.store.findFolderByName(ctx, tenantID, curParent, clean)
		if err == nil {
			leaf = existing
			idCopy := existing.ID
			curParent = &idCopy
			continue
		}
		if !errors.Is(err, apperr.NotFound) {
			return Folder{}, apperr.Internal.WithCause(err)
		}
		created, err := s.store.createFolder(ctx, Folder{
			ID:       id.New(),
			TenantID: tenantID,
			ParentID: curParent,
			OwnerID:  reqctx.UserID(ctx),
			Name:     clean,
		})
		if err != nil {
			return Folder{}, apperr.Internal.WithCause(err)
		}
		leaf = created
		idCopy := created.ID
		curParent = &idCopy
	}
	if leaf.ID == "" && curParent != nil {
		return s.store.getFolder(ctx, tenantID, *curParent)
	}
	return leaf, nil
}

const fileOwner = `SELECT ARRAY[owner_id] FROM files WHERE id = $1 AND tenant_id = $2`

// mayChangeFile: the caller can see the file, and manages it in the tree (a Drive file) or
// uploaded it or is an admin (an attachment).
func (s *Service) mayChangeFile(ctx context.Context, fileID string) error {
	if err := fileaccess.Check(ctx, s.store.db, fileID); err != nil {
		return err
	}
	var drive *bool
	if err := s.store.db.QueryRow(ctx, `SELECT in_drive FROM files WHERE id = $1`, fileID).Scan(&drive); err != nil {
		return apperr.Internal.WithCause(err)
	}
	if drive != nil && *drive {
		_, err := doctree.Require(ctx, s.store.db, "file", fileID, doctree.Manage)
		return err
	}
	return ownership.Require(ctx, s.store.db, fileOwner, fileID)
}

func (s *Service) UpdateFolder(ctx context.Context, folderID string, name *string, parentID *string, clearParent bool) (Folder, error) {
	tenantID := reqctx.TenantID(ctx)
	if name == nil && parentID == nil && !clearParent {
		return s.store.getFolder(ctx, tenantID, folderID)
	}
	if _, err := doctree.Require(ctx, s.store.db, "folder", folderID, doctree.Manage); err != nil {
		return Folder{}, err
	}
	var safeName *string
	if name != nil {
		v := sanitizeFolderName(*name)
		safeName = &v
	}
	if parentID != nil && *parentID != "" {
		if _, err := doctree.Require(ctx, s.store.db, "folder", *parentID, doctree.Edit); err != nil {
			return Folder{}, err
		}
		if *parentID == folderID {
			return Folder{}, apperr.Validation.WithFields(map[string]any{"parent_id": "cannot move folder into itself"})
		}
		// Ensure target parent exists and is not a descendant of folderID.
		cur := *parentID
		for depth := 0; depth < 25; depth++ {
			fl, err := s.store.getFolder(ctx, tenantID, cur)
			if err != nil {
				return Folder{}, err
			}
			if fl.ParentID == nil || *fl.ParentID == "" {
				break
			}
			if *fl.ParentID == folderID {
				return Folder{}, apperr.Validation.WithFields(map[string]any{"parent_id": "cannot move folder into descendant"})
			}
			cur = *fl.ParentID
		}
	}
	return s.store.updateFolder(ctx, tenantID, folderID, safeName, parentID, clearParent)
}

func (s *Service) DeleteFolder(ctx context.Context, folderID string) error {
	if _, err := doctree.Require(ctx, s.store.db, "folder", folderID, doctree.Manage); err != nil {
		return err
	}
	if ownership.RequireAdmin(ctx) != nil {
		others, err := s.store.holdsOthersItems(ctx, reqctx.TenantID(ctx), folderID, reqctx.UserID(ctx))
		if err != nil {
			return apperr.Internal.WithCause(err)
		}
		if others {
			return apperr.Forbidden.WithMessage("Thư mục đang có tệp hoặc thư mục của người khác, hãy nhờ quản trị viên xóa")
		}
	}
	return s.store.deleteFolder(ctx, reqctx.TenantID(ctx), folderID)
}

func (s *Service) UpdateFile(ctx context.Context, fileID string, filename *string, folderID *string, clearFolder bool) (File, error) {
	tenantID := reqctx.TenantID(ctx)
	if err := s.mayChangeFile(ctx, fileID); err != nil {
		return File{}, err
	}
	if filename == nil && folderID == nil && !clearFolder {
		return s.store.get(ctx, tenantID, fileID)
	}
	var safeName *string
	if filename != nil {
		v := sanitize(*filename)
		safeName = &v
	}
	if folderID != nil && *folderID != "" {
		if _, err := doctree.Require(ctx, s.store.db, "folder", *folderID, doctree.Edit); err != nil {
			return File{}, err
		}
	}
	return s.store.updateFile(ctx, tenantID, fileID, safeName, folderID, clearFolder)
}

func (s *Service) DeleteFile(ctx context.Context, fileID string) error {
	if err := s.mayChangeFile(ctx, fileID); err != nil {
		return err
	}
	return s.store.deleteFile(ctx, reqctx.TenantID(ctx), fileID)
}
