// Package meetings wiring.
package meetings

import (
	"context"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
)

type Deps struct {
	DB               *pgxpool.Pool
	LiveKitURL       string // public ws(s):// URL handed to clients (VITE_LIVEKIT_URL / LIVEKIT_PUBLIC_URL)
	LiveKitAPIURL    string // http(s):// URL the server calls for host controls (LIVEKIT_URL); defaults to LiveKitURL
	LiveKitAPIKey    string
	LiveKitAPISecret string
	TokenTTL         time.Duration
	// Live refreshes the open screens of these people (optional).
	Live func(ctx context.Context, tenantID string, userIDs []string, topic string)
	// Signal hands data to one person's open tabs: how two browsers of a built-in room find each other.
	Signal func(ctx context.Context, tenantID, userID string, data any)
	// ICEServers is a JSON list of RTCIceServer (optional): add a TURN server here.
	ICEServers string
}

func New(d Deps) *Service {
	return &Service{
		store:      &store{db: d.DB},
		live:       d.Live,
		liveKitURL: d.LiveKitURL,
		apiURL:     apiURL(d.LiveKitAPIURL, d.LiveKitURL),
		apiKey:     d.LiveKitAPIKey,
		apiSecret:  d.LiveKitAPISecret,
		tokenTTL:   d.TokenTTL,
		signal:     d.Signal,
		ice:        iceServers(d.ICEServers),
	}
}

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "meetings" }

func (m *module) Routes(r chi.Router) {
	r.Route("/meetings", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("meetings"))
		(&handler{svc: m.svc}).routes(g)
	})
}
