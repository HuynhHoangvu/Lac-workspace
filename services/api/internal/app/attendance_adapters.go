package app

import (
	"context"

	"github.com/lark-platform/api/internal/notifications"
)

// attendanceNotifier forwards attendance reviews and reminders to the inbox.
type attendanceNotifier struct{ svc *notifications.Service }

func (n attendanceNotifier) Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error {
	return n.svc.Notify(ctx, notifications.Note{
		TenantID: tenantID, UserIDs: userIDs, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "attendance_record", ResourceID: resourceID, Data: data,
	})
}
