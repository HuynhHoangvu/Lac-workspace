package notifications

import (
	"context"
	"log/slog"
	"strings"

	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/reqctx"
)

func (s *Service) EventHandler() events.Handler {
	return func(ctx context.Context, e events.Event) {
		if e.Type != "message.created" || e.TenantID == "" || e.Resource.ID == "" {
			return
		}
		sent, err := s.store.createMessageNotifications(ctx, e.TenantID, e.ID, e.Resource.ID, e.Actor.ID)
		if err != nil {
			slog.ErrorContext(ctx, "notifications: consume event", "event_id", e.ID, "err", err)
			return
		}
		s.deliver(ctx, e.TenantID, sent)
	}
}

// List pages through the bell. box "do" keeps what waits for this person, "fyi" the rest, "" both.
func (s *Service) List(ctx context.Context, box, before string, limit int) ([]Notification, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	return s.store.list(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), box, before, limit)
}

func (s *Service) UnreadCount(ctx context.Context) (count, todo, fyi int, err error) {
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
	Quiet        bool // bell only, nothing on the phone
}

// Notify writes one inbox entry per recipient. Used by calendar (invites,
// reminders) and future modules that are not driven by the event bus.
func (s *Service) Notify(ctx context.Context, n Note) error {
	if len(n.UserIDs) == 0 {
		return nil
	}
	if n.Data == nil {
		n.Data = map[string]any{}
	}
	if _, ok := n.Data["link"]; !ok {
		n.Data["link"] = linkFor(n)
	}
	fresh, err := s.store.createNotes(ctx, n)
	if err != nil {
		return err
	}
	urgent, _ := n.Data["urgent"].(bool)
	link, _ := n.Data["link"].(string)
	approve := ""
	if n.Type == "approval.requested" {
		approve = n.ResourceID
	}
	out := make([]delivery, 0, len(fresh))
	for _, uid := range fresh {
		out = append(out, delivery{UserID: uid, Title: n.Title, Body: n.Body, Link: link, Tag: n.Key, Urgent: urgent, Quiet: n.Quiet, Approve: approve})
	}
	s.deliver(ctx, n.TenantID, out)
	return nil
}

// linkFor is where a click on the note opens in the web app.
func linkFor(n Note) string {
	switch {
	case n.Type == "announcement":
		return "/announcements?id=" + strings.TrimPrefix(strings.TrimPrefix(n.Key, "ann-remind:"), "ann:")
	case n.ResourceType == "approval_request" && n.ResourceID != "" && n.Type != "approval.delegated":
		return "/approval?request=" + n.ResourceID
	case strings.HasPrefix(n.Type, "approval"):
		return "/approval"
	case n.Type == "attendance.pending":
		return "/attendance?tab=review"
	case n.ResourceType == "attendance_record":
		return "/attendance"
	case n.ResourceType == "meegle_task" && n.ResourceID != "":
		return "/meegle?task=" + n.ResourceID
	case n.ResourceType == "crm_deal" && n.ResourceID != "":
		return "/crm/deals/" + n.ResourceID
	case n.ResourceType == "form_response":
		return "/forms"
	}
	return "" // calendar notes carry event_id; the bell opens those itself
}
