package app

import (
	"context"

	"github.com/lark-platform/api/internal/notifications"
)

// formsNotifier forwards form response submissions to the form creator's inbox.
type formsNotifier struct{ svc *notifications.Service }

func (n formsNotifier) Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error {
	return n.svc.Notify(ctx, notifications.Note{
		TenantID: tenantID, UserIDs: userIDs, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "form_response", ResourceID: resourceID, Data: data,
	})
}
