package logistics

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func reply(w http.ResponseWriter, r *http.Request, out any, err error) {
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, out)
}

func decode[T any](w http.ResponseWriter, r *http.Request) (T, bool) {
	var in T
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
		httpx.Fail(w, r, apperr.Validation)
		return in, false
	}
	return in, true
}

func (h *handler) listShipments(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	out, err := h.svc.Shipments(r.Context(), q.Get("status"), q.Get("q"))
	reply(w, r, out, err)
}

func (h *handler) getShipment(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Shipment(r.Context(), chi.URLParam(r, "id"))
	reply(w, r, out, err)
}

func (h *handler) createShipment(w http.ResponseWriter, r *http.Request) {
	if in, ok := decode[ShipmentInput](w, r); ok {
		out, err := h.svc.CreateShipment(r.Context(), in)
		reply(w, r, out, err)
	}
}

func (h *handler) addEvent(w http.ResponseWriter, r *http.Request) {
	if in, ok := decode[EventInput](w, r); ok {
		out, err := h.svc.AddEvent(r.Context(), chi.URLParam(r, "id"), in)
		reply(w, r, out, err)
	}
}

func (h *handler) listVehicles(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Vehicles(r.Context())
	reply(w, r, out, err)
}

func (h *handler) createVehicle(w http.ResponseWriter, r *http.Request) {
	if in, ok := decode[VehicleInput](w, r); ok {
		out, err := h.svc.CreateVehicle(r.Context(), in)
		reply(w, r, out, err)
	}
}

func (h *handler) updateVehicle(w http.ResponseWriter, r *http.Request) {
	if in, ok := decode[VehicleInput](w, r); ok {
		out, err := h.svc.UpdateVehicle(r.Context(), chi.URLParam(r, "id"), in)
		reply(w, r, out, err)
	}
}

func (h *handler) listHubs(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Hubs(r.Context())
	reply(w, r, out, err)
}

func (h *handler) createHub(w http.ResponseWriter, r *http.Request) {
	if in, ok := decode[HubInput](w, r); ok {
		out, err := h.svc.CreateHub(r.Context(), in)
		reply(w, r, out, err)
	}
}

func (h *handler) updateHub(w http.ResponseWriter, r *http.Request) {
	if in, ok := decode[HubInput](w, r); ok {
		out, err := h.svc.UpdateHub(r.Context(), chi.URLParam(r, "id"), in)
		reply(w, r, out, err)
	}
}

func (h *handler) listIncidents(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Incidents(r.Context())
	reply(w, r, out, err)
}

func (h *handler) createIncident(w http.ResponseWriter, r *http.Request) {
	if in, ok := decode[IncidentInput](w, r); ok {
		out, err := h.svc.CreateIncident(r.Context(), in)
		reply(w, r, out, err)
	}
}

func (h *handler) approveIncident(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Approve(r.Context(), chi.URLParam(r, "id"))
	reply(w, r, out, err)
}

func (h *handler) resolveIncident(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Resolve(r.Context(), chi.URLParam(r, "id"))
	reply(w, r, out, err)
}
