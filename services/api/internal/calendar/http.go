package calendar

import (
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/reqctx"
)

type handler struct{ svc *Service }

// ── DTOs ───────────────────────────────────────────────────────────────────

type eventReq struct {
	Title       string      `json:"title" validate:"required,max=200"`
	Description string      `json:"description" validate:"max=5000"`
	Location    string      `json:"location" validate:"max=300"`
	Start       time.Time   `json:"start" validate:"required"`
	End         time.Time   `json:"end" validate:"required"`
	AllDay      bool        `json:"all_day"`
	Timezone    string      `json:"timezone" validate:"max=64"`
	Recurrence  *Recurrence `json:"recurrence"`
	Visibility  string      `json:"visibility" validate:"omitempty,oneof=default private"`
	AttendeeIDs []string    `json:"attendee_ids" validate:"max=200"`
	WithMeeting bool        `json:"with_meeting"`
	Reminders   []int       `json:"reminders" validate:"max=5"`
	RoomID      string      `json:"room_id" validate:"max=64"`
	CompanyWide bool        `json:"company_wide"`
	DeptIDs     []string    `json:"dept_ids" validate:"max=50"`
}

func (r eventReq) input() Input {
	return Input(r)
}

type rsvpReq struct {
	Status string `json:"status" validate:"required,oneof=accepted tentative declined"`
}

type attendeeDTO struct {
	UserID      string `json:"user_id"`
	DisplayName string `json:"display_name"`
	Email       string `json:"email"`
	RSVP        string `json:"rsvp"`
	IsOrganizer bool   `json:"is_organizer"`
}

type eventDTO struct {
	ID          string        `json:"id"`
	OrganizerID string        `json:"organizer_id"`
	Title       string        `json:"title"`
	Description string        `json:"description"`
	Location    string        `json:"location"`
	Start       time.Time     `json:"start"`
	End         time.Time     `json:"end"`
	AllDay      bool          `json:"all_day"`
	Timezone    string        `json:"timezone"`
	Recurrence  *Recurrence   `json:"recurrence"`
	Exdates     []time.Time   `json:"exdates"`
	Visibility  string        `json:"visibility"`
	MeetingID   *string       `json:"meeting_id"`
	Reminders   []int32       `json:"reminders"`
	Attendees   []attendeeDTO `json:"attendees,omitempty"`
	UpdatedAt   time.Time     `json:"updated_at"`
	CompanyWide bool          `json:"company_wide"`
	RoomID      string        `json:"room_id"`
	RoomName    string        `json:"room_name"`
}

func toEventDTO(e Event, as []Attendee) eventDTO {
	out := eventDTO{
		ID: e.ID, OrganizerID: e.OrganizerID, Title: e.Title, Description: e.Description, Location: e.Location,
		Start: e.StartAt, End: e.EndAt, AllDay: e.AllDay, Timezone: e.Timezone, Recurrence: e.Recurrence,
		Exdates: e.Exdates, Visibility: e.Visibility, MeetingID: e.MeetingID, Reminders: e.Reminders, UpdatedAt: e.UpdatedAt,
		CompanyWide: e.CompanyWide, RoomID: e.RoomID, RoomName: e.RoomName,
	}
	if out.Exdates == nil {
		out.Exdates = []time.Time{}
	}
	if out.Reminders == nil {
		out.Reminders = []int32{}
	}
	for _, a := range as {
		out.Attendees = append(out.Attendees, attendeeDTO(a))
	}
	return out
}

type occurrenceDTO struct {
	EventID         string    `json:"event_id"`
	OccurrenceStart time.Time `json:"occurrence_start"`
	Start           time.Time `json:"start"`
	End             time.Time `json:"end"`
	Title           string    `json:"title"`
	AllDay          bool      `json:"all_day"`
	Location        string    `json:"location"`
	Recurring       bool      `json:"recurring"`
	OrganizerID     string    `json:"organizer_id"`
	IsOrganizer     bool      `json:"is_organizer"`
	MyRSVP          string    `json:"my_rsvp"`
	MeetingID       *string   `json:"meeting_id"`
	Visibility      string    `json:"visibility"`
	RoomName        string    `json:"room_name"`
	CompanyWide     bool      `json:"company_wide"`
}

type busyDTO struct {
	UserID    string    `json:"user_id"`
	Start     time.Time `json:"start"`
	End       time.Time `json:"end"`
	AllDay    bool      `json:"all_day"`
	Title     string    `json:"title"` // "Bận" for private events
	EventID   string    `json:"event_id,omitempty"`
	Tentative bool      `json:"tentative"`
}

func parseRange(r *http.Request) (time.Time, time.Time, error) {
	q := r.URL.Query()
	from, err1 := time.Parse(time.RFC3339, q.Get("from"))
	to, err2 := time.Parse(time.RFC3339, q.Get("to"))
	if err1 != nil || err2 != nil {
		return time.Time{}, time.Time{}, apperr.BadRequest.WithFields(map[string]any{"from/to": "RFC3339 required"})
	}
	return from, to, nil
}

// ── handlers ───────────────────────────────────────────────────────────────

func (h *handler) list(w http.ResponseWriter, r *http.Request) {
	from, to, err := parseRange(r)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	occ, err := h.svc.List(r.Context(), from, to)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	me := reqctx.UserID(r.Context())
	out := make([]occurrenceDTO, 0, len(occ))
	for _, o := range occ {
		out = append(out, occurrenceDTO{
			EventID: o.ID, OccurrenceStart: o.Occ.Start, Start: o.Occ.Start, End: o.Occ.End,
			Title: o.Title, AllDay: o.AllDay, Location: o.Location, Recurring: o.Recurrence != nil,
			OrganizerID: o.OrganizerID, IsOrganizer: o.OrganizerID == me, MyRSVP: o.RSVP,
			MeetingID: o.MeetingID, Visibility: o.Visibility, RoomName: o.RoomName, CompanyWide: o.CompanyWide,
		})
	}
	httpx.OK(w, out)
}

func (h *handler) freebusy(w http.ResponseWriter, r *http.Request) {
	from, to, err := parseRange(r)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var users []string
	for _, u := range strings.Split(r.URL.Query().Get("users"), ",") {
		if u = strings.TrimSpace(u); u != "" {
			users = append(users, u)
		}
	}
	occ, names, err := h.svc.FreeBusy(r.Context(), users, from, to)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	busy := make([]busyDTO, 0, len(occ))
	for _, o := range occ {
		b := busyDTO{UserID: o.UserID, Start: o.Occ.Start, End: o.Occ.End, AllDay: o.AllDay, Title: "Bận", Tentative: o.RSVP == "tentative" || o.RSVP == "needs_action"}
		if o.Visibility != "private" {
			b.Title, b.EventID = o.Title, o.ID
		}
		busy = append(busy, b)
	}
	httpx.OK(w, map[string]any{"users": names, "busy": busy})
}

func (h *handler) create(w http.ResponseWriter, r *http.Request) {
	var in eventReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	e, err := h.svc.Create(r.Context(), in.input())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	_, as, _ := h.svc.Get(r.Context(), e.ID)
	httpx.Created(w, toEventDTO(e, as))
}

func (h *handler) get(w http.ResponseWriter, r *http.Request) {
	e, as, err := h.svc.Get(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toEventDTO(e, as))
}

func (h *handler) update(w http.ResponseWriter, r *http.Request) {
	var in eventReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	e, err := h.svc.Update(r.Context(), chi.URLParam(r, "id"), in.input())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	_, as, _ := h.svc.Get(r.Context(), e.ID)
	httpx.OK(w, toEventDTO(e, as))
}

func (h *handler) del(w http.ResponseWriter, r *http.Request) {
	var occ *time.Time
	if v := r.URL.Query().Get("occurrence"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			httpx.Fail(w, r, apperr.BadRequest.WithFields(map[string]any{"occurrence": "RFC3339"}))
			return
		}
		occ = &t
	}
	if err := h.svc.Delete(r.Context(), chi.URLParam(r, "id"), occ); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) rsvp(w http.ResponseWriter, r *http.Request) {
	var in rsvpReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.RSVP(r.Context(), chi.URLParam(r, "id"), in.Status); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) routes(r chi.Router) {
	r.Get("/events", h.list)
	r.Post("/events", h.create)
	r.Get("/events/{id}", h.get)
	r.Patch("/events/{id}", h.update)
	r.Delete("/events/{id}", h.del)
	r.Post("/events/{id}/rsvp", h.rsvp)
	r.Get("/freebusy", h.freebusy)
}
