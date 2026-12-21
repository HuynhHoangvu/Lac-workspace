package forms

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/events"
)

type Deps struct {
	DB       *pgxpool.Pool
	Notifier Notifier
	Tables   Tables      // optional: Base tables responses can be copied into
	Bus      *events.Bus // optional: publishes form.submitted for automations
}

func New(d Deps) *Service {
	s := NewService(d.DB, d.Notifier)
	s.tables, s.bus = d.Tables, d.Bus
	return s
}

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "forms" }

func (m *module) Routes(r chi.Router) {
	r.Route("/forms", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("forms"))
		(&handler{svc: m.svc}).routes(g)
	})
}
