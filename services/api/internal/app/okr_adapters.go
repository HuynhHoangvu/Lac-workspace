package app

import (
	"context"

	"github.com/lark-platform/api/internal/notifications"
)

// okrNotifier forwards weekly OKR check-in reminders to the inbox.
type okrNotifier struct{ svc *notifications.Service }

func (n okrNotifier) Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error {
	return n.svc.Notify(ctx, notifications.Note{
		TenantID: tenantID, UserIDs: userIDs, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "okr_objective", ResourceID: resourceID, Data: data,
	})
}
