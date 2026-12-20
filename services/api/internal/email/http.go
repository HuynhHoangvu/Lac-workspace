package email

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func (h *handler) routes(r chi.Router) {
	r.Get("/messages", h.listEmails)
	r.Post("/messages", h.sendEmail)
	r.Get("/messages/{id}", h.getEmail)
	r.Post("/messages/{id}/read", h.markRead)
	r.Post("/messages/{id}/star", h.markStarred)
	r.Delete("/messages/{id}", h.deleteEmail)
}

func (h *handler) listEmails(w http.ResponseWriter, r *http.Request) {
	folder := r.URL.Query().Get("folder")
	starredOnly := r.URL.Query().Get("starred") == "true"
	search := r.URL.Query().Get("q")

	list, err := h.svc.Emails(r.Context(), folder, starredOnly, search)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, list)
}

func (h *handler) sendEmail(w http.ResponseWriter, r *http.Request) {
	var in SendEmailInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.SendEmail(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) getEmail(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	res, err := h.svc.EmailByID(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) markRead(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in ToggleReadInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.MarkRead(r.Context(), id, in.IsRead); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]bool{"is_read": in.IsRead})
}

func (h *handler) markStarred(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in ToggleStarInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.MarkStarred(r.Context(), id, in.IsStarred); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]bool{"is_starred": in.IsStarred})
}

func (h *handler) deleteEmail(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.svc.DeleteEmail(r.Context(), id); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"status": "deleted"})
}
