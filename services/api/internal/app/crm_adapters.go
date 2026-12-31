package app

import (
	"context"
	"time"

	"github.com/lark-platform/api/internal/calendar"
	"github.com/lark-platform/api/internal/notifications"
)

// crmNotifier forwards CRM reminders, hand-overs and mentions to the inbox.
type crmNotifier struct{ svc *notifications.Service }

func (n crmNotifier) Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, dealID string, quiet bool) error {
	return n.svc.Notify(ctx, notifications.Note{
		TenantID: tenantID, UserIDs: userIDs, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "crm_deal", ResourceID: dealID, Quiet: quiet,
	})
}

// crmCalendar books a customer appointment in the caller's own calendar.
type crmCalendar struct{ svc *calendar.Service }

func (c crmCalendar) Book(ctx context.Context, title, location string, start, end time.Time) error {
	_, err := c.svc.Create(ctx, calendar.Input{Title: title, Location: location, Start: start, End: end,
		Timezone: "Asia/Ho_Chi_Minh", Reminders: []int{30}})
	return err
}
