package meetings

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

type createMeetingReq struct {
	Title string `json:"title" validate:"omitempty,max=200"`
}

func (h *handler) list(w http.ResponseWriter, r *http.Request) {
	ms, err := h.svc.ListMeetings(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]MeetingDTO, 0, len(ms))
	for _, m := range ms {
		out = append(out, toMeetingDTO(m))
	}
	httpx.OK(w, out)
}

func (h *handler) create(w http.ResponseWriter, r *http.Request) {
	var in createMeetingReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	m, err := h.svc.CreateMeeting(r.Context(), in.Title)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toMeetingDTO(m))
}

func (h *handler) token(w http.ResponseWriter, r *http.Request) {
	tok, err := h.svc.IssueToken(r.Context(), chi.URLParam(r, "meetingID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, tok)
}

func (h *handler) routes(r chi.Router) {
	r.Get("/", h.list)
	r.Post("/", h.create)
	r.Post("/{meetingID}/token", h.token)
}
