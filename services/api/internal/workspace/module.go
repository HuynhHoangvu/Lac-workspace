// Package workspace owns tenants, memberships, departments and invitations
// (blueprint §2, §8). Service also implements authz.MembershipResolver so the
// authz middleware can resolve the caller's role.
package workspace

import (
	"context"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/audit"
	"github.com/lark-platform/api/shared/mail"
)

type Deps struct {
	DB         *pgxpool.Pool
	Directory  UserDirectory
	Mail       mail.Sender
	Audit      *audit.Recorder
	WebBaseURL string
	Policy     InvitePolicy // optional; nil allows every invite
	// SetProducts switches apps on or off in the workspace of ctx; nil leaves all on.
	SetProducts func(ctx context.Context, products map[string]bool) error
}

func New(d Deps) *Service {
	return &Service{
		store:       &store{db: d.DB},
		dir:         d.Directory,
		mail:        d.Mail,
		audit:       d.Audit,
		web:         d.WebBaseURL,
		policy:      d.Policy,
		setProducts: d.SetProducts,
	}
}

type module struct {
	h *handler
}

// NewModule wires HTTP. requireAuth is authz middleware's RequireAuth; the
// checker and middleware are used for per-route authorization.
func NewModule(svc *Service, checker *authz.Checker, mw *authz.Middleware, requireAuth func(http.Handler) http.Handler) internal.Module {
	return &module{h: &handler{svc: svc, can: checker, mw: mw, require: requireAuth}}
}

func (m *module) Name() string { return "workspace" }

func (m *module) Routes(r chi.Router) { m.h.routes(r) }
