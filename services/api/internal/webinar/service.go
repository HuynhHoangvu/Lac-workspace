package webinar

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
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

// The host runs the webinar; attendees only register, ask and vote.
const (
	webinarHost = `SELECT array_remove(ARRAY[created_by], NULL) FROM webinars WHERE id = $1 AND tenant_id = $2`
	qaHost      = `SELECT array_remove(ARRAY[w.created_by], NULL) FROM webinar_qa q
		JOIN webinars w ON w.id = q.webinar_id WHERE q.id = $1 AND w.tenant_id = $2`
)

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

func (s *Service) getUserInfo(ctx context.Context, userID string) string {
	var name string
	err := s.db.QueryRow(ctx, `SELECT COALESCE(display_name, 'Người dùng') FROM users WHERE id = $1`, userID).Scan(&name)
	if err != nil || name == "" {
		return "Người dùng"
	}
	return name
}

func (s *Service) Webinars(ctx context.Context, status, search string) ([]Webinar, error) {
	tid := reqctx.TenantID(ctx)
	list, err := s.store.ListWebinars(ctx, tid, status, search)
	return list, wrap(err)
}

func (s *Service) WebinarByID(ctx context.Context, webinarID string) (*Webinar, error) {
	tid := reqctx.TenantID(ctx)
	w, err := s.store.GetWebinar(ctx, tid, webinarID)
	if err != nil {
		return nil, wrap(err)
	}
	if w == nil {
		return nil, apperr.NotFound.WithMessage("Không tìm thấy hội thảo trực tuyến")
	}
	return w, nil
}

func (s *Service) CreateWebinar(ctx context.Context, in CreateWebinarInput) (*Webinar, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if in.ScheduledStart.IsZero() {
		in.ScheduledStart = time.Now().Add(1 * time.Hour)
	}
	if in.ScheduledEnd.IsZero() {
		in.ScheduledEnd = in.ScheduledStart.Add(1 * time.Hour)
	}
	if in.MaxAttendees <= 0 {
		in.MaxAttendees = 500
	}
	w, err := s.store.CreateWebinar(ctx, tid, uid, in)
	return w, wrap(err)
}

func (s *Service) UpdateWebinar(ctx context.Context, webinarID string, in UpdateWebinarInput) (*Webinar, error) {
	if err := ownership.Require(ctx, s.db, webinarHost, webinarID); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	w, err := s.store.UpdateWebinar(ctx, tid, webinarID, in)
	return w, wrap(err)
}

func (s *Service) DeleteWebinar(ctx context.Context, webinarID string) error {
	if err := ownership.Require(ctx, s.db, webinarHost, webinarID); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	return wrap(s.store.DeleteWebinar(ctx, tid, webinarID))
}

func (s *Service) SetWebinarStatus(ctx context.Context, webinarID, status string) error {
	if err := ownership.Require(ctx, s.db, webinarHost, webinarID); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	return wrap(s.store.UpdateWebinarStatus(ctx, tid, webinarID, status))
}

func (s *Service) Registrations(ctx context.Context, webinarID string) ([]Registration, error) {
	tid := reqctx.TenantID(ctx)
	list, err := s.store.ListRegistrations(ctx, tid, webinarID)
	return list, wrap(err)
}

func (s *Service) Register(ctx context.Context, webinarID string, in RegisterInput) (*Registration, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if err := tenantref.Check(ctx, s.db, tenantref.Webinars, tid, webinarID); err != nil {
		return nil, err
	}
	reg, err := s.store.Register(ctx, tid, webinarID, uid, in)
	return reg, wrap(err)
}

func (s *Service) QA(ctx context.Context, webinarID string) ([]QAItem, error) {
	tid := reqctx.TenantID(ctx)
	list, err := s.store.ListQA(ctx, tid, webinarID)
	return list, wrap(err)
}

func (s *Service) AskQA(ctx context.Context, webinarID string, in AskQAInput) (*QAItem, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if in.UserName == "" {
		in.UserName = s.getUserInfo(ctx, uid)
	}
	if err := tenantref.Check(ctx, s.db, tenantref.Webinars, tid, webinarID); err != nil {
		return nil, err
	}
	qa, err := s.store.AskQA(ctx, tid, webinarID, uid, in)
	return qa, wrap(err)
}

func (s *Service) UpvoteQA(ctx context.Context, qaID string) error {
	tid := reqctx.TenantID(ctx)
	return wrap(s.store.UpvoteQA(ctx, tid, qaID))
}

func (s *Service) AnswerQA(ctx context.Context, qaID string, in AnswerQAInput) error {
	if err := ownership.Require(ctx, s.db, qaHost, qaID); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	return wrap(s.store.AnswerQA(ctx, tid, qaID, in.Answer))
}

func (s *Service) Polls(ctx context.Context, webinarID string) ([]Poll, error) {
	tid := reqctx.TenantID(ctx)
	list, err := s.store.ListPolls(ctx, tid, webinarID)
	return list, wrap(err)
}

func (s *Service) CreatePoll(ctx context.Context, webinarID string, in CreatePollInput) (*Poll, error) {
	if err := ownership.Require(ctx, s.db, webinarHost, webinarID); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	if err := tenantref.Check(ctx, s.db, tenantref.Webinars, tid, webinarID); err != nil {
		return nil, err
	}
	p, err := s.store.CreatePoll(ctx, tid, webinarID, in)
	return p, wrap(err)
}

func (s *Service) VotePoll(ctx context.Context, pollID string, in VotePollInput) error {
	tid := reqctx.TenantID(ctx)
	return wrap(s.store.VotePoll(ctx, tid, pollID, in.OptionID))
}
