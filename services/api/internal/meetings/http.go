package meetings

import (
	"context"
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

func (h *handler) room(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Room(r.Context(), chi.URLParam(r, "meetingID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, out)
}

type participantReq struct {
	Identity string `json:"identity" validate:"required,max=64"`
}

// participant runs a host action on one person in the room.
func (h *handler) participant(act func(*Service, context.Context, string, string) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in participantReq
		if err := httpx.Decode(r, &in); err != nil {
			httpx.Fail(w, r, err)
			return
		}
		if err := act(h.svc, r.Context(), chi.URLParam(r, "meetingID"), in.Identity); err != nil {
			httpx.Fail(w, r, err)
			return
		}
		httpx.NoContent(w)
	}
}

func (h *handler) rules(w http.ResponseWriter, r *http.Request) {
	var in Settings
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.SetRules(r.Context(), chi.URLParam(r, "meetingID"), in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

type handReq struct {
	Up bool `json:"up"`
}

func (h *handler) hand(w http.ResponseWriter, r *http.Request) {
	var in handReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.Hand(r.Context(), chi.URLParam(r, "meetingID"), in.Up); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

type sessionReq struct {
	Session string `json:"session" validate:"required,max=64"`
}

func (h *handler) alive(w http.ResponseWriter, r *http.Request) {
	var in sessionReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out, err := h.svc.Alive(r.Context(), chi.URLParam(r, "meetingID"), in.Session)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, out)
}

func (h *handler) leave(w http.ResponseWriter, r *http.Request) {
	var in sessionReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.Leave(r.Context(), chi.URLParam(r, "meetingID"), in.Session); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) signal(w http.ResponseWriter, r *http.Request) {
	var in SignalIn
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.Signal(r.Context(), chi.URLParam(r, "meetingID"), in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) end(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.End(r.Context(), chi.URLParam(r, "meetingID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) routes(r chi.Router) {
	r.Get("/", h.list)
	r.Post("/", h.create)
	r.Get("/{meetingID}", h.room)
	r.Post("/{meetingID}/token", h.token)
	r.Post("/{meetingID}/alive", h.alive)
	r.Post("/{meetingID}/leave", h.leave)
	r.Post("/{meetingID}/signal", h.signal)
	r.Post("/{meetingID}/mute", h.participant((*Service).Mute))
	r.Post("/{meetingID}/remove", h.participant((*Service).Remove))
	r.Post("/{meetingID}/admit", h.participant((*Service).Admit))
	r.Post("/{meetingID}/allow-speak", h.participant((*Service).AllowSpeak))
	r.Post("/{meetingID}/stop-speak", h.participant((*Service).StopSpeak))
	r.Post("/{meetingID}/add-cohost", h.participant((*Service).AddCohost))
	r.Post("/{meetingID}/drop-cohost", h.participant((*Service).DropCohost))
	r.Post("/{meetingID}/hand", h.hand)
	r.Patch("/{meetingID}/rules", h.rules)
	r.Post("/{meetingID}/end", h.end)
}
