package app

import (
	"context"

	"github.com/lark-platform/api/internal/meetings"
	"github.com/lark-platform/api/internal/notifications"
)

// calendarMeetings lets calendar attach a video meeting without importing the
// meetings module.
type calendarMeetings struct{ svc *meetings.Service }

func (m calendarMeetings) CreateMeetingID(ctx context.Context, title string) (string, error) {
	mt, err := m.svc.CreateMeeting(ctx, title)
	return mt.ID, err
}

// calendarNotifier forwards calendar invites/reminders to the inbox.
type calendarNotifier struct{ svc *notifications.Service }

func (n calendarNotifier) Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, eventID string, data map[string]any) error {
	return n.svc.Notify(ctx, notifications.Note{
		TenantID: tenantID, UserIDs: userIDs, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "calendar_event", ResourceID: eventID, Data: data,
	})
}
