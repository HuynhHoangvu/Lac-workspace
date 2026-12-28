// Package docs is Smart Docs + Wiki: block documents in a page tree, Yjs-backed
// collaborative editing via the realtime sidecar, and Postgres full-text search
// (blueprint §13-16, §20).
//
// Access model: shared/doctree (view, comment, edit, manage, inherited from the folders and pages
// above). 'private' documents are closed to everyone without a grant, company admins included.
package docs

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/doctree"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/kv"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
)

const collabTokenTTL = 12 * time.Hour

type Service struct {
	store  *store
	tokens *kv.Store // collab tokens: token -> JSON{user,doc,tenant,write}
	bus    *events.Bus
}

// ── access control ────────────────────────────────────────────────────────

// level is the caller's level on the document (doctree.None..Manage), from the shared tree rule.
func (s *Service) level(ctx context.Context, d Document) (int, error) {
	return doctree.Level(ctx, s.store.db, "document", d.ID)
}

func (s *Service) access(ctx context.Context, d Document) (canRead, canWrite bool, err error) {
	n, err := s.level(ctx, d)
	return n >= doctree.View, n >= doctree.Edit, err
}

func (s *Service) loadForRead(ctx context.Context, docID string) (Document, error) {
	d, err := s.store.documentByID(ctx, reqctx.TenantID(ctx), docID)
	if err != nil {
		return Document{}, err
	}
	r, _, err := s.access(ctx, d)
	if err != nil {
		return Document{}, apperr.Internal.WithCause(err)
	}
	if !r {
		return Document{}, apperr.NotFound
	}
	return d, nil
}

func (s *Service) loadForWrite(ctx context.Context, docID string) (Document, error) {
	d, err := s.store.documentByID(ctx, reqctx.TenantID(ctx), docID)
	if err != nil {
		return Document{}, err
	}
	_, wOK, err := s.access(ctx, d)
	if err != nil {
		return Document{}, apperr.Internal.WithCause(err)
	}
	if !wOK {
		return Document{}, apperr.Forbidden
	}
	return d, nil
}

// ── spaces ────────────────────────────────────────────────────────────────

func (s *Service) CreateSpace(ctx context.Context, name string, icon *string) (Space, error) {
	if strings.TrimSpace(name) == "" {
		return Space{}, apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	return s.store.createSpace(ctx, reqctx.TenantID(ctx), name, icon, reqctx.UserID(ctx))
}

func (s *Service) ListSpaces(ctx context.Context) ([]Space, error) {
	return s.store.listSpaces(ctx, reqctx.TenantID(ctx))
}

// ── documents ─────────────────────────────────────────────────────────────

type CreateDocInput struct {
	Title      string
	Icon       *string
	SpaceID    *string
	ParentID   *string
	FolderID   *string
	Visibility string
}

func (s *Service) CreateDocument(ctx context.Context, in CreateDocInput) (Document, error) {
	if err := tenantref.CheckOpt(ctx, s.store.db, tenantref.WikiSpaces, reqctx.TenantID(ctx), in.SpaceID); err != nil {
		return Document{}, apperr.BadRequest.WithFields(map[string]any{"space_id": "not found"})
	}
	// A new page under a page, or in a folder, needs edit rights there.
	if in.ParentID != nil {
		if _, err := doctree.Require(ctx, s.store.db, "document", *in.ParentID, doctree.Edit); err != nil {
			return Document{}, err
		}
		in.FolderID = nil
	}
	if in.FolderID != nil && *in.FolderID != "" {
		if _, err := doctree.Require(ctx, s.store.db, "folder", *in.FolderID, doctree.Edit); err != nil {
			return Document{}, err
		}
	} else {
		in.FolderID = nil
	}
	vis := in.Visibility
	if vis != "private" {
		vis = "workspace"
	}
	d, err := s.store.createDocument(ctx, Document{
		TenantID: reqctx.TenantID(ctx), SpaceID: in.SpaceID, ParentID: in.ParentID, FolderID: in.FolderID,
		Title: strings.TrimSpace(in.Title), Icon: in.Icon, Visibility: vis,
		CreatedBy: reqctx.UserID(ctx),
	})
	if err == nil && s.bus != nil {
		s.bus.Publish(ctx, events.Event{
			Type: "document.created", TenantID: d.TenantID,
			Payload: map[string]any{"id": d.ID, "title": d.Title, "space_id": d.SpaceID},
		})
	}
	return d, err
}

func (s *Service) GetDocument(ctx context.Context, docID string) (Document, error) {
	return s.loadForRead(ctx, docID)
}

// GetDocumentWithLevel also says how far the caller may go, so screens can hide what they cannot do.
func (s *Service) GetDocumentWithLevel(ctx context.Context, docID string) (Document, int, error) {
	d, err := s.loadForRead(ctx, docID)
	if err != nil {
		return Document{}, 0, err
	}
	n, err := s.level(ctx, d)
	return d, n, err
}

// ListTree returns every document in a space (or the personal top level when
// spaceID is empty) that the caller may read. The client assembles the tree.
func (s *Service) ListTree(ctx context.Context, spaceID string) ([]Document, error) {
	all, err := s.store.listDocuments(ctx, reqctx.TenantID(ctx), spaceID)
	if err != nil {
		return nil, err
	}
	out := make([]Document, 0, len(all))
	for _, d := range all {
		r, _, err := s.access(ctx, d)
		if err != nil {
			return nil, apperr.Internal.WithCause(err)
		}
		if r {
			out = append(out, d)
		}
	}
	return out, nil
}

type UpdateDocInput struct {
	Title      string
	Icon       *string
	Visibility string
}

func (s *Service) UpdateDocument(ctx context.Context, docID string, in UpdateDocInput) (Document, error) {
	d, err := s.loadForWrite(ctx, docID)
	if err != nil {
		return Document{}, err
	}
	vis := d.Visibility
	if (in.Visibility == "workspace" || in.Visibility == "private") && in.Visibility != vis {
		// who reaches the document is a manage-level change
		if _, err := doctree.Require(ctx, s.store.db, "document", docID, doctree.Manage); err != nil {
			return Document{}, err
		}
		vis = in.Visibility
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = d.Title
	}
	return s.store.updateMeta(ctx, d.TenantID, docID, title, in.Icon, vis)
}

// SaveContent is the non-realtime write path (also used by the collab sidecar
// via the internal endpoint). ydoc may be nil to update only the search text.
func (s *Service) SaveContent(ctx context.Context, docID, text string, ydoc []byte) error {
	d, err := s.loadForWrite(ctx, docID)
	if err != nil {
		return err
	}
	return s.store.saveContent(ctx, d.TenantID, docID, text, ydoc, reqctx.UserID(ctx))
}

// ArchiveDocument moves the document to the trash (manage level).
func (s *Service) ArchiveDocument(ctx context.Context, docID string) error {
	if _, err := doctree.Require(ctx, s.store.db, "document", docID, doctree.Manage); err != nil {
		return err
	}
	return s.store.archive(ctx, reqctx.TenantID(ctx), docID)
}

// Grant is the older single-person share call; read and write are view and edit.
func (s *Service) Grant(ctx context.Context, docID, subjectUserID, action string) error {
	level := map[string]string{"read": "view", "write": "edit"}[action]
	if level == "" {
		if _, ok := doctree.Parse(action); !ok {
			return apperr.Validation.WithFields(map[string]any{"action": "view|comment|edit|manage"})
		}
		level = action
	}
	if _, err := doctree.Require(ctx, s.store.db, "document", docID, doctree.Manage); err != nil {
		return err
	}
	return s.store.grant(ctx, reqctx.TenantID(ctx), docID, subjectUserID, level)
}

func (s *Service) Search(ctx context.Context, query string, limit int) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"q": "required"})
	}
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	t, _ := reqctx.TenantFrom(ctx)
	// The filter is doc_level itself, the same rule as opening the document, so search cannot
	// show text the caller may not open.
	return s.store.search(ctx, t.ID, reqctx.UserID(ctx), t.Role, query, limit)
}

// Version is one saved snapshot of a document.
type Version struct {
	ID        string
	SavedBy   *string
	SavedName string
	CreatedAt time.Time
}

// Versions lists recent snapshots; history is for people who may edit.
func (s *Service) Versions(ctx context.Context, docID string) ([]Version, error) {
	if _, err := doctree.Require(ctx, s.store.db, "document", docID, doctree.Edit); err != nil {
		return nil, err
	}
	return s.store.versions(ctx, reqctx.TenantID(ctx), docID)
}

// VersionState returns one snapshot's Yjs state. Restoring happens in the editor, which writes the
// old content as a new change, so open editors and the realtime sidecar stay in step.
func (s *Service) VersionState(ctx context.Context, docID, versionID string) ([]byte, error) {
	if _, err := doctree.Require(ctx, s.store.db, "document", docID, doctree.Edit); err != nil {
		return nil, err
	}
	return s.store.versionState(ctx, reqctx.TenantID(ctx), docID, versionID)
}

// ── collab tokens (handed to the realtime sidecar by the browser) ──────────

type collabClaims struct {
	UserID     string `json:"user_id"`
	DocumentID string `json:"document_id"`
	TenantID   string `json:"tenant_id"`
	CanWrite   bool   `json:"can_write"`
}

func (s *Service) IssueCollabToken(ctx context.Context, docID string) (string, error) {
	d, err := s.store.documentByID(ctx, reqctx.TenantID(ctx), docID)
	if err != nil {
		return "", err
	}
	r, w, err := s.access(ctx, d)
	if err != nil {
		return "", apperr.Internal.WithCause(err)
	}
	if !r {
		return "", apperr.NotFound
	}
	tok := id.Prefixed("collab")
	claims := collabClaims{UserID: reqctx.UserID(ctx), DocumentID: docID, TenantID: d.TenantID, CanWrite: w}
	raw, _ := json.Marshal(claims)
	if err := s.tokens.Put(ctx, tok, string(raw), collabTokenTTL); err != nil {
		return "", apperr.Internal.WithCause(err)
	}
	return tok, nil
}

// VerifyCollabToken is called by the realtime sidecar. It does NOT consume the
// token (the sidecar may reconnect within the TTL). The token only says who is asking: access is
// decided again on every call, so removing a member or a grant takes effect while a document is open.
func (s *Service) VerifyCollabToken(ctx context.Context, token string) (collabClaims, error) {
	raw, err := s.tokens.Peek(ctx, token)
	if err != nil {
		return collabClaims{}, apperr.Unauthorized
	}
	var c collabClaims
	if json.Unmarshal([]byte(raw), &c) != nil {
		return collabClaims{}, apperr.Unauthorized
	}
	ctx = reqctx.WithTenant(reqctx.WithIdentity(ctx, reqctx.Identity{UserID: c.UserID}), reqctx.Tenant{ID: c.TenantID})
	role, err := s.store.activeRole(ctx, c.TenantID, c.UserID)
	if err != nil {
		return collabClaims{}, err
	}
	ctx = reqctx.WithTenant(ctx, reqctx.Tenant{ID: c.TenantID, Role: role})
	d, err := s.loadForRead(ctx, c.DocumentID)
	if err != nil {
		return collabClaims{}, err
	}
	if _, c.CanWrite, err = s.access(ctx, d); err != nil {
		return collabClaims{}, apperr.Internal.WithCause(err)
	}
	return c, nil
}

// LoadYdocByToken / SaveYdocByToken are the sidecar's persistence hooks. They
// authorize with a collab token instead of a session.
func (s *Service) LoadYdocByToken(ctx context.Context, token string) ([]byte, error) {
	c, err := s.VerifyCollabToken(ctx, token)
	if err != nil {
		return nil, err
	}
	return s.store.latestYdoc(ctx, c.TenantID, c.DocumentID)
}

func (s *Service) SaveYdocByToken(ctx context.Context, token string, ydoc []byte, text string) error {
	c, err := s.VerifyCollabToken(ctx, token)
	if err != nil {
		return err
	}
	if !c.CanWrite {
		return apperr.Forbidden
	}
	if text == "" {
		// sidecar path: persist the Yjs snapshot, leave search text alone
		return s.store.saveYdocOnly(ctx, c.TenantID, c.DocumentID, ydoc, c.UserID)
	}
	return s.store.saveContent(ctx, c.TenantID, c.DocumentID, text, ydoc, c.UserID)
}
