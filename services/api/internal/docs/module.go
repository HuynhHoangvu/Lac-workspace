// Package docs wiring.
package docs

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/kv"
)

type Deps struct {
	DB         *pgxpool.Pool
	Redis      *redis.Client
	Bus        *events.Bus
	SidecarURL string // e.g. ws://localhost:1234 — handed to browser clients
}

func New(d Deps) *Service {
	return &Service{
		store:  &store{db: d.DB},
		tokens: kv.New(d.Redis, "collab:tok:"),
		bus:    d.Bus,
	}
}

type module struct {
	h       *handler
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, sidecarURL string, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{
		h:       &handler{svc: svc, sidecarURL: sidecarURL},
		require: requireAuth,
		tenant:  requireTenant,
	}
}

func (m *module) Name() string { return "docs" }

func (m *module) Routes(r chi.Router) {
	// Session-authenticated API.
	r.Group(func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("docs"))

		g.Get("/wiki/spaces", m.h.listSpaces)
		g.Post("/wiki/spaces", m.h.createSpace)

		g.Get("/documents", m.h.listTree)
		g.Post("/documents", m.h.createDoc)
		g.Get("/documents/{docID}", m.h.getDoc)
		g.Patch("/documents/{docID}", m.h.updateDoc)
		g.Delete("/documents/{docID}", m.h.archiveDoc)
		g.Put("/documents/{docID}/content", m.h.saveContent)
		g.Post("/documents/{docID}/permissions", m.h.grant)
		g.Post("/documents/{docID}/collab-token", m.h.collabToken)
		g.Get("/documents/{docID}/versions", m.h.listVersions)
		g.Get("/documents/{docID}/versions/{versionID}", m.h.versionState)

		g.Get("/search", m.h.search)
	})

	// Sidecar-only endpoints: authorized by a collab token, not a session.
	r.Route("/internal/collab", func(g chi.Router) {
		g.Post("/verify", m.h.collabVerify)
		g.Get("/doc", m.h.collabLoad)
		g.Put("/doc", m.h.collabSave)
	})
}
