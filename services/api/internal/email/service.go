package email

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/fileaccess"
	"github.com/lark-platform/api/shared/reqctx"
)

type Service struct {
	store *Store
	db    *pgxpool.Pool
}

func NewService(db *pgxpool.Pool) *Service {
	return &Service{
		store: NewStore(db),
		db:    db,
	}
}

func wrap(err error) error {
	if err == nil {
		return nil
	}
	var ae *apperr.Error
	if errors.As(err, &ae) {
		return err
	}
	return apperr.Internal.WithCause(err)
}

// getUser returns the caller's real address and display name. There is no fallback identity:
// guessing one would send mail "from" someone else.
func (s *Service) getUser(ctx context.Context, userID string) (string, string, error) {
	var email, name string
	if err := s.db.QueryRow(ctx, `SELECT email, COALESCE(display_name, email) FROM users WHERE id = $1`, userID).Scan(&email, &name); err != nil {
		return "", "", apperr.Unauthorized
	}
	return email, name, nil
}

// myEmail is the caller's own address, used to decide which messages they may see. There is no
// fallback address: a lookup failure must not fall back to an address shared by other callers.
func (s *Service) myEmail(ctx context.Context) (string, error) {
	var email string
	if err := s.db.QueryRow(ctx, `SELECT email FROM users WHERE id = $1`, reqctx.UserID(ctx)).Scan(&email); err != nil || email == "" {
		return "", apperr.Unauthorized
	}
	return email, nil
}

func (s *Service) Emails(ctx context.Context, folder string, starredOnly bool, search string) ([]EmailMessage, error) {
	tid := reqctx.TenantID(ctx)
	me, err := s.myEmail(ctx)
	if err != nil {
		return nil, err
	}
	list, err := s.store.ListEmails(ctx, tid, me, folder, starredOnly, search)
	return list, wrap(err)
}

func (s *Service) EmailByID(ctx context.Context, id string) (*EmailMessage, error) {
	tid := reqctx.TenantID(ctx)
	me, err := s.myEmail(ctx)
	if err != nil {
		return nil, err
	}
	m, err := s.store.GetEmail(ctx, tid, me, id)
	if err != nil {
		return nil, wrap(err)
	}
	if m == nil {
		return nil, apperr.NotFound.WithMessage("Không tìm thấy email")
	}
	return m, nil
}

func (s *Service) SendEmail(ctx context.Context, in SendEmailInput) (*EmailMessage, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	senderEmail, senderName, err := s.getUser(ctx, uid)
	if err != nil {
		return nil, err
	}
	ids := make([]string, len(in.Attachments))
	for i, a := range in.Attachments {
		ids[i] = a.ID
	}
	if err := fileaccess.Check(ctx, s.db, ids...); err != nil {
		return nil, apperr.Validation.WithFields(map[string]any{"attachments": "not found"})
	}

	m, err := s.store.SendEmail(ctx, tid, senderEmail, senderName, in)
	return m, wrap(err)
}

func (s *Service) MarkRead(ctx context.Context, id string, isRead bool) error {
	tid := reqctx.TenantID(ctx)
	me, err := s.myEmail(ctx)
	if err != nil {
		return err
	}
	return wrap(s.store.MarkRead(ctx, tid, me, id, isRead))
}

func (s *Service) MarkStarred(ctx context.Context, id string, isStarred bool) error {
	tid := reqctx.TenantID(ctx)
	me, err := s.myEmail(ctx)
	if err != nil {
		return err
	}
	return wrap(s.store.MarkStarred(ctx, tid, me, id, isStarred))
}

func (s *Service) DeleteEmail(ctx context.Context, id string) error {
	tid := reqctx.TenantID(ctx)
	me, err := s.myEmail(ctx)
	if err != nil {
		return err
	}
	return wrap(s.store.MoveToTrashOrDelete(ctx, tid, me, id))
}
