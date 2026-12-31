// Package iam owns identity: users, sessions, authentication and the /me
// endpoints (blueprint §8, §9). It exposes Service (business logic, also
// implements authz.SessionResolver) and a thin Module for HTTP wiring.
package iam

import (
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/shared/audit"
	"github.com/lark-platform/api/shared/kv"
	"github.com/lark-platform/api/shared/mail"
	"github.com/lark-platform/api/shared/ratelimit"
	"github.com/lark-platform/api/shared/totp"
)

type Deps struct {
	DB         *pgxpool.Pool
	Mail       mail.Sender
	Limiter    *ratelimit.Limiter
	Audit      *audit.Recorder
	OAuth      *OAuth // optional
	Captcha    Turnstile
	OTPTickets *kv.Store
	SessionTTL time.Duration
	WebBaseURL string
	Demo       bool // the public demo: sample accounts open without a password
}

// New builds the iam Service.
func New(d Deps) *Service {
	box, err := totp.NewBox(os.Getenv("TOTP_ENC_KEY"))
	if err != nil {
		slog.Error("2FA disabled", "err", err)
	}
	return &Service{
		store:      &store{db: d.DB},
		mail:       d.Mail,
		limiter:    d.Limiter,
		audit:      d.Audit,
		oauth:      d.OAuth,
		sessionTTL: d.SessionTTL,
		webBaseURL: d.WebBaseURL,
		captcha:    d.Captcha,
		otpTickets: d.OTPTickets,
		totpBox:    box,
		demo:       d.Demo,
	}
}

type module struct {
	h           *handler
	requireAuth func(http.Handler) http.Handler
}

// NewModule wires the HTTP layer. requireAuth comes from the authz middleware.
func NewModule(svc *Service, cookie CookieConfig, requireAuth func(http.Handler) http.Handler) internal.Module {
	return &module{
		h:           &handler{svc: svc, cookie: cookie},
		requireAuth: requireAuth,
	}
}

func (m *module) Name() string { return "iam" }

func (m *module) Routes(r chi.Router) { m.h.routes(r, m.requireAuth) }
