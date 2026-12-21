package approval

import (
	"context"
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
	// Live, when set, tells these people's open screens that something changed.
	Live func(ctx context.Context, tenantID string, userIDs []string, topic string)
	Bus  *events.Bus // optional: publishes approval.approved / approval.rejected
}

func New(d Deps) *Service {
	s := NewService(d.DB, d.Notifier)
	s.live, s.bus = d.Live, d.Bus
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

func (m *module) Name() string { return "approval" }

func (m *module) Routes(r chi.Router) {
	r.Route("/approval", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("approval"))
		(&handler{svc: m.svc}).routes(g)
	})
}
