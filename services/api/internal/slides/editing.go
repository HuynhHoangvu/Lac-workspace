package slides

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

// Slides are edited one person per slide (soft lock): the editor's page renews the claim every
// few seconds and it lapses after lockSeconds without renewal.
// shortcut: no live co-editing of one slide; move slides onto the Hocuspocus sidecar (Yjs) if teams need it.
const lockSeconds = 30

type Editing struct {
	SlideID     string `json:"slide_id"`
	EditingBy   string `json:"editing_by"`
	EditingName string `json:"editing_name"`
	Mine        bool   `json:"mine"`
}

// ClaimEditing takes or renews the caller's claim on a slide and says who holds it.
func (s *Service) ClaimEditing(ctx context.Context, slideID string) (Editing, error) {
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	tag, err := s.db.Exec(ctx, `
		UPDATE slides SET editing_by = $3, editing_until = now() + make_interval(secs => $4)
		WHERE tenant_id = $1 AND id = $2 AND (editing_by IS NULL OR editing_by = $3 OR editing_until < now())`,
		tid, slideID, uid, lockSeconds)
	if err != nil {
		return Editing{}, wrap(err)
	}
	if tag.RowsAffected() == 1 {
		return Editing{SlideID: slideID, EditingBy: uid, Mine: true}, nil
	}
	holder, name, err := s.holder(ctx, slideID)
	if err != nil {
		return Editing{}, err
	}
	return Editing{SlideID: slideID, EditingBy: holder, EditingName: name, Mine: holder == uid}, nil
}

// ReleaseEditing drops the caller's claim, e.g. when they move to another slide.
func (s *Service) ReleaseEditing(ctx context.Context, slideID string) error {
	_, err := s.db.Exec(ctx, `UPDATE slides SET editing_by = NULL, editing_until = NULL
		WHERE tenant_id = $1 AND id = $2 AND editing_by = $3`, reqctx.TenantID(ctx), slideID, reqctx.UserID(ctx))
	return wrap(err)
}

// holder is who has a live claim on the slide ("" when nobody).
func (s *Service) holder(ctx context.Context, slideID string) (string, string, error) {
	var id, name string
	err := s.db.QueryRow(ctx, `
		SELECT CASE WHEN s.editing_until > now() THEN coalesce(s.editing_by, '') ELSE '' END,
		       CASE WHEN s.editing_until > now() THEN coalesce(u.display_name, '') ELSE '' END
		FROM slides s LEFT JOIN users u ON u.id = s.editing_by
		WHERE s.tenant_id = $1 AND s.id = $2`, reqctx.TenantID(ctx), slideID).Scan(&id, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", apperr.NotFound.WithMessage("Slide not found")
	}
	return id, name, wrap(err)
}

// checkNotLocked refuses a change while someone else is editing the slide.
func (s *Service) checkNotLocked(ctx context.Context, slideID string) error {
	holder, name, err := s.holder(ctx, slideID)
	if err != nil || holder == "" || holder == reqctx.UserID(ctx) {
		return err
	}
	if name == "" {
		name = "Người khác"
	}
	return apperr.Conflict.WithMessage(name + " đang sửa slide này")
}
