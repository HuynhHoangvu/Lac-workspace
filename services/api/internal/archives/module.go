// Package archives is the digital records archive (hồ sơ số hóa) behind the /records page.
package archives

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
)

type Deps struct{ DB *pgxpool.Pool }

func New(d Deps) *Service { return &Service{db: d.DB} }

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "archives" }

func (m *module) Routes(r chi.Router) {
	r.Route("/archives", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("archives"))
		h := &handler{svc: m.svc}
		g.Get("/", h.list)
		g.Post("/", h.create)
		g.Get("/{id}", h.get)
		g.Post("/{id}/sign", h.sign)
		g.Delete("/{id}", h.remove)
	})
}
