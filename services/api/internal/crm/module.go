// Package crm is Lạc's sales module: customers, deals on a stage board, the next task for each
// deal, and one activity log per deal. access.go decides who sees what.
package crm

import (
	"context"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/internal/files"
	"github.com/lark-platform/api/shared/audit"
	"github.com/lark-platform/api/shared/events"
)

// Notifier writes idempotent inbox notifications (an adapter in app.go).
type Notifier interface {
	Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, dealID string, quiet bool) error
}

// Booker puts an appointment in the caller's calendar.
type Booker interface {
	Book(ctx context.Context, title, location string, start, end time.Time) error
}

// Files checks a file before it is attached, and signs a link to one this module lets the caller open.
type Files interface {
	AllReady(ctx context.Context, fileIDs []string) (bool, error)
	Open(ctx context.Context, fileID string) (files.File, string, error)
}

type Deps struct {
	Files    Files
	DB       *pgxpool.Pool
	Audit    *audit.Recorder
	Bus      *events.Bus
	Notifier Notifier
	Calendar Booker
	// Live tells these people's open screens that something changed.
	Live func(ctx context.Context, tenantID string, userIDs []string, topic string)
}

type Service struct {
	db     *pgxpool.Pool
	audit  *audit.Recorder
	bus    *events.Bus
	notify Notifier
	cal    Booker
	files  Files
	live   func(ctx context.Context, tenantID string, userIDs []string, topic string)
	now    func() time.Time
}

func New(d Deps) *Service {
	return &Service{db: d.DB, audit: d.Audit, bus: d.Bus, notify: d.Notifier, cal: d.Calendar, files: d.Files, live: d.Live, now: time.Now}
}

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "crm" }

func (m *module) Routes(r chi.Router) {
	r.Route("/crm", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("crm"))
		routes(g, m.svc)
	})
}

// vn is the business day of every date in this module.
var vn = func() *time.Location {
	if l, err := time.LoadLocation("Asia/Ho_Chi_Minh"); err == nil {
		return l
	}
	return time.FixedZone("ICT", 7*3600)
}()

func (s *Service) today() string { return s.now().In(vn).Format("2006-01-02") }
