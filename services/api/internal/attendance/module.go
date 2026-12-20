package attendance

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
)

type Deps struct {
	DB       *pgxpool.Pool
	Files    Files    // required: validates the out-of-zone photo
	Notifier Notifier // optional
}

func New(d Deps) *Service {
	loc, err := time.LoadLocation("Asia/Ho_Chi_Minh")
	if err != nil {
		loc = time.FixedZone("ICT", 7*3600)
	}
	return &Service{pool: d.DB, store: &store{db: d.DB}, files: d.Files, notify: d.Notifier, loc: loc}
}

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "attendance" }

func (m *module) Routes(r chi.Router) {
	r.Route("/attendance", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("attendance"))
		(&handler{svc: m.svc}).routes(g)
	})
}
