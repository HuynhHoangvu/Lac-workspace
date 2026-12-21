package okr

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
)

type Deps struct {
	DB       *pgxpool.Pool
	Notifier Notifier
}

func New(d Deps) *Service {
	s := NewService(d.DB)
	s.notify = d.Notifier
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

func (m *module) Name() string { return "okr" }

func (m *module) Routes(r chi.Router) {
	r.Route("/okr", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("okr"))
		(&handler{svc: m.svc}).routes(g)
	})
}
