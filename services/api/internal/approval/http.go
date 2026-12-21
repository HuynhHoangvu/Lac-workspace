package approval

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func (h *handler) routes(r chi.Router) {
	r.Get("/definitions", h.definitions)
	r.Post("/definitions", h.createDefinition)
	r.Patch("/definitions/{id}", h.updateDefinition)
	r.Get("/delegations", h.delegations)
	r.Post("/delegations", h.createDelegation)
	r.Delete("/delegations/{id}", h.deleteDelegation)
	r.Get("/requests", h.requests)
	r.Post("/requests", h.createRequest)
	r.Get("/requests/{id}", h.requestByID)
	r.Post("/requests/{id}/action", h.action)
}

func (h *handler) definitions(w http.ResponseWriter, r *http.Request) {
	defs, err := h.svc.Definitions(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, defs)
}

func (h *handler) createDefinition(w http.ResponseWriter, r *http.Request) {
	var in CreateDefinitionInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	def, err := h.svc.CreateDefinition(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, def)
}

func (h *handler) requests(w http.ResponseWriter, r *http.Request) {
	tab := r.URL.Query().Get("tab")
	if tab == "" {
		tab = "to_review"
	}
	status := r.URL.Query().Get("status")
	reqs, err := h.svc.Requests(r.Context(), tab, status)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, reqs)
}

func (h *handler) createRequest(w http.ResponseWriter, r *http.Request) {
	var in CreateRequestInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	req, err := h.svc.CreateRequest(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, req)
}

func (h *handler) requestByID(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	req, err := h.svc.RequestByID(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, req)
}

func (h *handler) action(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in ActionInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	req, err := h.svc.Action(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, req)
}

func (h *handler) updateDefinition(w http.ResponseWriter, r *http.Request) {
	var in CreateDefinitionInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	def, err := h.svc.UpdateDefinition(r.Context(), chi.URLParam(r, "id"), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, def)
}

func (h *handler) delegations(w http.ResponseWriter, r *http.Request) {
	d, err := h.svc.Delegations(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, d)
}

func (h *handler) createDelegation(w http.ResponseWriter, r *http.Request) {
	var in DelegationInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	d, err := h.svc.CreateDelegation(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, d)
}

func (h *handler) deleteDelegation(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteDelegation(r.Context(), chi.URLParam(r, "id")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}
