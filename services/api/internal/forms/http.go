package forms

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func (h *handler) routes(r chi.Router) {
	r.Get("/", h.forms)
	r.Post("/", h.createForm)
	r.Get("/{id}", h.formByID)
	r.Patch("/{id}", h.updateForm)
	r.Delete("/{id}", h.deleteForm)
	r.Get("/{id}/responses", h.responses)
	r.Get("/{id}/stats", h.stats)
	r.Post("/{id}/responses", h.submitResponse)
	r.Put("/{id}/base-table", h.linkBase)
}

func (h *handler) linkBase(w http.ResponseWriter, r *http.Request) {
	var in LinkBaseInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	f, err := h.svc.LinkBase(r.Context(), chi.URLParam(r, "id"), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, f)
}

func (h *handler) forms(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	list, err := h.svc.Forms(r.Context(), status)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, list)
}

func (h *handler) createForm(w http.ResponseWriter, r *http.Request) {
	var in CreateFormInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	f, err := h.svc.CreateForm(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, f)
}

func (h *handler) formByID(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	f, err := h.svc.FormByID(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, f)
}

func (h *handler) updateForm(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in UpdateFormInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	f, err := h.svc.UpdateForm(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, f)
}

func (h *handler) deleteForm(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.svc.DeleteForm(r.Context(), id); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) responses(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	resps, err := h.svc.Responses(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, resps)
}

func (h *handler) stats(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	st, err := h.svc.Stats(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, st)
}

func (h *handler) submitResponse(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in SubmitResponseInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	resp, err := h.svc.SubmitResponse(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, resp)
}
