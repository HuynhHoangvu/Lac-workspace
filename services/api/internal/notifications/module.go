package notifications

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
	// Live, when set, tells these people's open apps to refresh the bell now.
	Live  func(ctx context.Context, tenantID string, userIDs []string)
	VAPID VAPID
}

func New(d Deps) *Service { return &Service{store: &store{db: d.DB}, live: d.Live, vapid: d.VAPID} }

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "notifications" }

func (m *module) Routes(r chi.Router) {
	r.Route("/notifications", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("notifications"))
		(&handler{svc: m.svc}).routes(g)
	})
}
