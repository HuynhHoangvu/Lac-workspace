package webinar

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func (h *handler) routes(r chi.Router) {
	r.Get("/webinars", h.listWebinars)
	r.Post("/webinars", h.createWebinar)
	r.Get("/webinars/{id}", h.getWebinar)
	r.Patch("/webinars/{id}", h.updateWebinar)
	r.Delete("/webinars/{id}", h.deleteWebinar)
	r.Post("/webinars/{id}/status", h.updateStatus)

	r.Get("/webinars/{id}/registrations", h.listRegistrations)
	r.Post("/webinars/{id}/register", h.register)

	r.Get("/webinars/{id}/qa", h.listQA)
	r.Post("/webinars/{id}/qa", h.askQA)
	r.Post("/webinars/qa/{qaId}/upvote", h.upvoteQA)
	r.Post("/webinars/qa/{qaId}/answer", h.answerQA)

	r.Get("/webinars/{id}/polls", h.listPolls)
	r.Post("/webinars/{id}/polls", h.createPoll)
	r.Post("/webinars/polls/{pollId}/vote", h.votePoll)
}

func (h *handler) listWebinars(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	search := r.URL.Query().Get("q")
	list, err := h.svc.Webinars(r.Context(), status, search)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, list)
}

func (h *handler) createWebinar(w http.ResponseWriter, r *http.Request) {
	var in CreateWebinarInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.CreateWebinar(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) getWebinar(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	res, err := h.svc.WebinarByID(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) updateWebinar(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in UpdateWebinarInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.UpdateWebinar(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) deleteWebinar(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.svc.DeleteWebinar(r.Context(), id); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"status": "deleted"})
}

func (h *handler) updateStatus(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var payload struct {
		Status string `json:"status"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.SetWebinarStatus(r.Context(), id, payload.Status); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"status": payload.Status})
}

func (h *handler) listRegistrations(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	list, err := h.svc.Registrations(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, list)
}

func (h *handler) register(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in RegisterInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.Register(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) listQA(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	list, err := h.svc.QA(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, list)
}

func (h *handler) askQA(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in AskQAInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.AskQA(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) upvoteQA(w http.ResponseWriter, r *http.Request) {
	qaID := chi.URLParam(r, "qaId")
	if err := h.svc.UpvoteQA(r.Context(), qaID); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"status": "upvoted"})
}

func (h *handler) answerQA(w http.ResponseWriter, r *http.Request) {
	qaID := chi.URLParam(r, "qaId")
	var in AnswerQAInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.AnswerQA(r.Context(), qaID, in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"status": "answered"})
}

func (h *handler) listPolls(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	list, err := h.svc.Polls(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, list)
}

func (h *handler) createPoll(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in CreatePollInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.CreatePoll(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) votePoll(w http.ResponseWriter, r *http.Request) {
	pollID := chi.URLParam(r, "pollId")
	var in VotePollInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.VotePoll(r.Context(), pollID, in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"status": "voted"})
}
