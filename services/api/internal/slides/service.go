package slides

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/fileaccess"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
)

type Service struct {
	store *store
	db    *pgxpool.Pool
}

func NewService(db *pgxpool.Pool) *Service {
	return &Service{
		store: newStore(db),
		db:    db,
	}
}

const deckOwner = `SELECT ARRAY[created_by] FROM slide_decks WHERE id = $1 AND tenant_id = $2`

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

func (s *Service) ensureSeed(ctx context.Context) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	name := s.getUserInfo(ctx, uid)
	_ = s.store.seedDefaultsIfEmpty(ctx, tid, uid, name)
}

func (s *Service) Decks(ctx context.Context, search string) ([]SlideDeck, error) {
	s.ensureSeed(ctx)
	tid := reqctx.TenantID(ctx)
	decks, err := s.store.Decks(ctx, tid, search)
	return decks, wrap(err)
}

func (s *Service) DeckByID(ctx context.Context, id string) (*SlideDeck, error) {
	tid := reqctx.TenantID(ctx)
	deck, err := s.store.DeckByID(ctx, tid, id)
	return deck, wrap(err)
}

func (s *Service) CreateDeck(ctx context.Context, in CreateDeckInput) (*SlideDeck, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if strings.TrimSpace(in.Title) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	name := s.getUserInfo(ctx, uid)
	deck, err := s.store.CreateDeck(ctx, tid, uid, name, in)
	return deck, wrap(err)
}

func (s *Service) UpdateDeck(ctx context.Context, id string, in UpdateDeckInput) (*SlideDeck, error) {
	tid := reqctx.TenantID(ctx)
	deck, err := s.store.UpdateDeck(ctx, tid, id, in)
	return deck, wrap(err)
}

func (s *Service) DeleteDeck(ctx context.Context, id string) error {
	if err := ownership.Require(ctx, s.db, deckOwner, id); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	err := s.store.DeleteDeck(ctx, tid, id)
	return wrap(err)
}

func (s *Service) CreateSlide(ctx context.Context, deckID string, in CreateSlideInput) (*Slide, error) {
	tid := reqctx.TenantID(ctx)
	if err := tenantref.Check(ctx, s.db, tenantref.SlideDecks, tid, deckID); err != nil {
		return nil, err
	}
	slide, err := s.store.CreateSlide(ctx, tid, deckID, in)
	return slide, wrap(err)
}

func (s *Service) UpdateSlide(ctx context.Context, slideID string, in UpdateSlideInput) (*Slide, error) {
	tid := reqctx.TenantID(ctx)
	if err := s.checkNotLocked(ctx, slideID); err != nil {
		return nil, err
	}
	if err := fileaccess.Check(ctx, s.db, in.Attachments...); err != nil {
		return nil, err
	}
	slide, err := s.store.UpdateSlide(ctx, tid, slideID, in)
	return slide, wrap(err)
}

func (s *Service) DeleteSlide(ctx context.Context, slideID string) error {
	tid := reqctx.TenantID(ctx)
	if err := s.checkNotLocked(ctx, slideID); err != nil {
		return err
	}
	err := s.store.DeleteSlide(ctx, tid, slideID)
	return wrap(err)
}

func (s *Service) DuplicateSlide(ctx context.Context, slideID string) (*Slide, error) {
	tid := reqctx.TenantID(ctx)
	slide, err := s.store.DuplicateSlide(ctx, tid, slideID)
	return slide, wrap(err)
}

func (s *Service) ReorderSlides(ctx context.Context, deckID string, in ReorderSlidesInput) error {
	tid := reqctx.TenantID(ctx)
	err := s.store.ReorderSlides(ctx, tid, deckID, in.SlideIDs)
	return wrap(err)
}
