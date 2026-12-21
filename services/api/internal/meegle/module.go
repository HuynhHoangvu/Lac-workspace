package meegle

import (
	"context"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
)

type Deps struct {
	DB *pgxpool.Pool
	// Notifier, when set, tells assignees about new work and changed due dates.
	Notifier Notifier
	// Live, when set, tells project members' open screens that something changed.
	Live func(ctx context.Context, tenantID string, userIDs []string, topic string)
}

func New(d Deps) *Service {
	s := NewService(d.DB)
	s.notify, s.live = d.Notifier, d.Live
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

func (m *module) Name() string { return "meegle" }

func (m *module) Routes(r chi.Router) {
	r.Route("/meegle", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("meegle"))
		(&handler{svc: m.svc}).routes(g)
	})
}
