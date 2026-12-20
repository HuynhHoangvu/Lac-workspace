package notifications

import (
	"context"
	"log/slog"

	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/reqctx"
)

type Service struct{ store *store }

func (s *Service) EventHandler() events.Handler {
	return func(ctx context.Context, e events.Event) {
		if e.Type != "message.created" || e.TenantID == "" || e.Resource.ID == "" {
			return
		}
		if err := s.store.createMessageNotifications(ctx, e.TenantID, e.ID, e.Resource.ID, e.Actor.ID); err != nil {
			slog.ErrorContext(ctx, "notifications: consume event", "event_id", e.ID, "err", err)
		}
	}
}

func (s *Service) List(ctx context.Context, before string, limit int) ([]Notification, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	return s.store.list(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), before, limit)
}

func (s *Service) UnreadCount(ctx context.Context) (int, error) {
	return s.store.unreadCount(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx))
}

func (s *Service) MarkRead(ctx context.Context, notificationID string) error {
	return s.store.markRead(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), notificationID)
}

func (s *Service) MarkAllRead(ctx context.Context) error {
	return s.store.markAllRead(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx))
}

func (s *Service) Preferences(ctx context.Context) (Preferences, error) {
	return s.store.getPreferences(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx))
}
func (s *Service) UpdatePreferences(ctx context.Context, inApp, push bool, digest string) (Preferences, error) {
	return s.store.updatePreferences(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), inApp, push, digest)
}
func (s *Service) RegisterDevice(ctx context.Context, platform, provider, token, label string) (PushDevice, error) {
	return s.store.upsertDevice(ctx, reqctx.UserID(ctx), platform, provider, token, label)
}
func (s *Service) ListDevices(ctx context.Context) ([]PushDevice, error) {
	return s.store.listDevices(ctx, reqctx.UserID(ctx))
}
func (s *Service) RevokeDevice(ctx context.Context, id string) error {
	return s.store.revokeDevice(ctx, reqctx.UserID(ctx), id)
}

// Note is a notification another module asks to deliver. Key makes delivery
// idempotent per user (it fills the event_id column), so retries and multiple
// API replicas never duplicate an entry.
type Note struct {
	TenantID     string
	UserIDs      []string
	Key          string
	Type         string
	Title        string
	Body         string
	ResourceType string
	ResourceID   string
	Data         map[string]any
}

// Notify writes one inbox entry per recipient. Used by calendar (invites,
// reminders) and future modules that are not driven by the event bus.
func (s *Service) Notify(ctx context.Context, n Note) error {
	if len(n.UserIDs) == 0 {
		return nil
	}
	return s.store.createNotes(ctx, n)
}
