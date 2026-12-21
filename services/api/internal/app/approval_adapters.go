package app

import (
	"context"

	"github.com/lark-platform/api/internal/notifications"
)

// approvalNotifier forwards approval status and review requests to notifications.
type approvalNotifier struct{ svc *notifications.Service }

func (n approvalNotifier) Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error {
	return n.svc.Notify(ctx, notifications.Note{
		TenantID: tenantID, UserIDs: userIDs, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "approval_request", ResourceID: resourceID, Data: data,
	})
}

// meegleNotifier forwards task assignments and due-date changes to notifications.
type meegleNotifier struct{ svc *notifications.Service }

func (n meegleNotifier) Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error {
	return n.svc.Notify(ctx, notifications.Note{
		TenantID: tenantID, UserIDs: userIDs, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "meegle_task", ResourceID: resourceID, Data: data,
	})
}
