// Package base wiring.
package base

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/events"
)

func New(db *pgxpool.Pool, bus *events.Bus) *Service {
	return &Service{store: &store{db: db}, bus: bus}
}

type module struct {
	h       *handler
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{h: &handler{svc: svc}, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "base" }

func (m *module) Routes(r chi.Router) {
	r.Group(func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("base"))
		m.h.routes(g)
	})
}
