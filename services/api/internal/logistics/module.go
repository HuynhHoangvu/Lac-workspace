// Package logistics backs the /logistics page: shipments with tracking events, fleet, hubs, incidents.
package logistics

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

func (m *module) Name() string { return "logistics" }

func (m *module) Routes(r chi.Router) {
	r.Route("/logistics", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("logistics"))
		h := &handler{svc: m.svc}
		g.Get("/shipments", h.listShipments)
		g.Post("/shipments", h.createShipment)
		g.Get("/shipments/{id}", h.getShipment)
		g.Post("/shipments/{id}/events", h.addEvent)
		g.Get("/vehicles", h.listVehicles)
		g.Post("/vehicles", h.createVehicle)
		g.Patch("/vehicles/{id}", h.updateVehicle)
		g.Get("/hubs", h.listHubs)
		g.Post("/hubs", h.createHub)
		g.Patch("/hubs/{id}", h.updateHub)
		g.Get("/incidents", h.listIncidents)
		g.Post("/incidents", h.createIncident)
		g.Post("/incidents/{id}/approve", h.approveIncident)
		g.Post("/incidents/{id}/resolve", h.resolveIncident)
	})
}
