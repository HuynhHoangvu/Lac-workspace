// Package chat wiring.
package chat

import (
	"net/http"
	"net/url"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/events"
)

type Deps struct {
	DB               *pgxpool.Pool
	Redis            *redis.Client
	Bus              *events.Bus
	WorkspaceMembers WorkspaceMembers
	Files            FileGuard
	Rules            ChannelPolicy
	WebBaseURL       string // for websocket Origin allow-listing
}

// New builds the chat Service and its Hub. Call Hub().Run(ctx) once to start
// the Redis fan-out loop.
func New(d Deps) *Service {
	hub := NewHub(d.Redis)
	return &Service{
		store: &store{db: d.DB},
		hub:   hub,
		bus:   d.Bus,
		wsm:   d.WorkspaceMembers,
		files: d.Files,
		rules: d.Rules,
	}
}

func (s *Service) Hub() *Hub { return s.hub }

type module struct {
	svc            *Service
	require        func(http.Handler) http.Handler
	tenant         func(http.Handler) http.Handler
	allowedOrigins []string
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler, webBaseURL string) internal.Module {
	origins := []string{}
	if u, err := url.Parse(webBaseURL); err == nil && u.Host != "" {
		origins = append(origins, u.Host)
	}
	return &module{svc: svc, require: requireAuth, tenant: requireTenant, allowedOrigins: origins}
}

func (m *module) Name() string { return "chat" }

func (m *module) Routes(r chi.Router) {
	r.Group(func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("chat"))
		(&handler{svc: m.svc}).routes(g)
		g.Get("/ws", func(w http.ResponseWriter, r *http.Request) {
			m.svc.serveWS(w, r, m.allowedOrigins)
		})
	})
}
