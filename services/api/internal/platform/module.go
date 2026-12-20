// Package platform wiring.
package platform

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
)

type Deps struct {
	DB      *pgxpool.Pool
	Users   UserProvisioner
	Members MembershipWriter
}

func New(d Deps) *Service {
	st := &store{db: d.DB}
	return &Service{store: st, users: d.Users, members: d.Members, disp: newDispatcher(st)}
}

type module struct {
	h       *handler
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{h: &handler{svc: svc}, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "platform" }

func (m *module) Routes(r chi.Router) {
	r.Group(func(g chi.Router) {
		g.Use(m.require, m.tenant)
		m.h.routes(g)
	})
}
