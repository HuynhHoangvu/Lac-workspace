// Package calendar is Lạc Calendar (docs/CALENDAR.md): events with optional
// recurrence, attendees and RSVP, free/busy lookups, reminders delivered to
// the notification inbox, and an optional linked video meeting.
package calendar

import (
	"context"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/events"
)

type Deps struct {
	DB       *pgxpool.Pool
	Members  WorkspaceMembers
	Meetings MeetingCreator // optional
	Notifier Notifier       // optional
	Bus      *events.Bus    // optional
	// Live, when set, tells these people's open screens that something changed.
	Live func(ctx context.Context, tenantID string, userIDs []string, topic string)
}

func New(d Deps) *Service {
	return &Service{store: &store{db: d.DB}, members: d.Members, meetings: d.Meetings, notify: d.Notifier, bus: d.Bus, live: d.Live}
}

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "calendar" }

func (m *module) Routes(r chi.Router) {
	r.Route("/calendar", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("calendar"))
		(&handler{svc: m.svc}).routes(g)
	})
}
