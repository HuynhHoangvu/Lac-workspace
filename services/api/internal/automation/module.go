// Package automation wiring.
package automation

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
)

type Deps struct {
	DB      *pgxpool.Pool
	Actions Actions
}

func New(d Deps) *Service {
	st := &store{db: d.DB}
	return &Service{store: st, engine: newEngine(st, d.Actions)}
}

type module struct {
	h       *handler
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{h: &handler{svc: svc}, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "automation" }

func (m *module) Routes(r chi.Router) {
	r.Group(func(g chi.Router) {
		g.Use(m.require, m.tenant)
		m.h.routes(g)
	})
}
