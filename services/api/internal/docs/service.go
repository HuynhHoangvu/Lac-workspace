// Package docs is Smart Docs + Wiki: block documents in a page tree, Yjs-backed
// collaborative editing via the realtime sidecar, and Postgres full-text search
// (blueprint §13-16, §20).
//
// Access model: a document is either 'workspace' (every member reads; MEMBER+
// writes) or 'private' (creator + workspace admins + explicit grants only).
// Explicit grants live in resource_permissions (resource_type='document').
package docs

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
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

func isWorkspaceAdmin(role string) bool { return role == "OWNER" || role == "ADMIN" }

func (s *Service) access(ctx context.Context, d Document) (canRead, canWrite bool, err error) {
	me := reqctx.UserID(ctx)
	role := ""
	if t, ok := reqctx.TenantFrom(ctx); ok {
		role = t.Role
	}
	if isWorkspaceAdmin(role) || d.CreatedBy == me {
		return true, true, nil
	}
	grant, err := s.store.explicitGrant(ctx, d.TenantID, d.ID, me)
	if err != nil {
		return false, false, err
	}
	if grant == "deny" {
		return false, false, nil
	}
	if grant == "write" {
		return true, true, nil
	}
	if d.Visibility == "workspace" {
		// every member reads; MEMBER writes; GUEST is read-only
		return true, role == "MEMBER", nil
	}
	// private: only an explicit read grant gets you in
	return grant == "read", false, nil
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
	Visibility string
}

func (s *Service) CreateDocument(ctx context.Context, in CreateDocInput) (Document, error) {
	if err := tenantref.CheckOpt(ctx, s.store.db, tenantref.WikiSpaces, reqctx.TenantID(ctx), in.SpaceID); err != nil {
		return Document{}, apperr.BadRequest.WithFields(map[string]any{"space_id": "not found"})
	}
	if in.ParentID != nil {
		if _, err := s.loadForRead(ctx, *in.ParentID); err != nil {
			return Document{}, apperr.BadRequest.WithFields(map[string]any{"parent_id": "not found"})
		}
	}
	vis := in.Visibility
	if vis != "private" {
		vis = "workspace"
	}
	d, err := s.store.createDocument(ctx, Document{
		TenantID: reqctx.TenantID(ctx), SpaceID: in.SpaceID, ParentID: in.ParentID,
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
	if in.Visibility == "workspace" || in.Visibility == "private" {
		// only the creator or a workspace admin may change visibility
		role := ""
		if t, ok := reqctx.TenantFrom(ctx); ok {
			role = t.Role
		}
		if d.CreatedBy == reqctx.UserID(ctx) || isWorkspaceAdmin(role) {
			vis = in.Visibility
		}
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

func (s *Service) ArchiveDocument(ctx context.Context, docID string) error {
	if _, err := s.loadForWrite(ctx, docID); err != nil {
		return err
	}
	return s.store.archive(ctx, reqctx.TenantID(ctx), docID)
}

func (s *Service) Grant(ctx context.Context, docID, subjectUserID, action string) error {
	if action != "read" && action != "write" {
		return apperr.Validation.WithFields(map[string]any{"action": "read|write"})
	}
	d, err := s.store.documentByID(ctx, reqctx.TenantID(ctx), docID)
	if err != nil {
		return err
	}
	role := ""
	if t, ok := reqctx.TenantFrom(ctx); ok {
		role = t.Role
	}
	if d.CreatedBy != reqctx.UserID(ctx) && !isWorkspaceAdmin(role) {
		return apperr.Forbidden
	}
	return s.store.grant(ctx, d.TenantID, docID, subjectUserID, action)
}

func (s *Service) Search(ctx context.Context, query string, limit int) ([]SearchHit, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"q": "required"})
	}
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	role := ""
	if t, ok := reqctx.TenantFrom(ctx); ok {
		role = t.Role
	}
	hits, err := s.store.search(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), query, isWorkspaceAdmin(role), limit)
	if err != nil {
		return nil, err
	}
	// The SQL is only a coarse pre-filter. access() is the single source of truth for "may this
	// user read this document" (it honours explicit deny), so every hit goes through it; otherwise
	// search would show text the user cannot open.
	out := hits[:0]
	for _, h := range hits {
		ok, _, aerr := s.access(ctx, h.Document)
		if aerr != nil {
			return nil, apperr.Internal.WithCause(aerr)
		}
		if ok {
			out = append(out, h)
		}
	}
	return out, nil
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
