package notifications

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

type preferencesReq struct {
	InAppMessages bool   `json:"in_app_messages"`
	PushMessages  bool   `json:"push_messages"`
	EmailDigest   string `json:"email_digest" validate:"required,oneof=none daily weekly"`
}
type deviceReq struct {
	Platform    string `json:"platform" validate:"required,oneof=ios android web"`
	Provider    string `json:"provider" validate:"required,oneof=apns fcm webpush"`
	PushToken   string `json:"push_token" validate:"required,max=4096"`
	DeviceLabel string `json:"device_label" validate:"omitempty,max=120"`
}

type notificationDTO struct {
	ID           string  `json:"id"`
	Type         string  `json:"type"`
	Title        string  `json:"title"`
	Body         string  `json:"body"`
	ResourceType *string `json:"resource_type"`
	ResourceID   *string `json:"resource_id"`
	Data         any     `json:"data"`
	ReadAt       any     `json:"read_at"`
	CreatedAt    any     `json:"created_at"`
}

func toDTO(n Notification) notificationDTO {
	var data any
	_ = json.Unmarshal(n.Data, &data)
	return notificationDTO{ID: n.ID, Type: n.Type, Title: n.Title, Body: n.Body, ResourceType: n.ResourceType, ResourceID: n.ResourceID, Data: data, ReadAt: n.ReadAt, CreatedAt: n.CreatedAt}
}

func (h *handler) routes(r chi.Router) {
	r.Get("/", h.list)
	r.Get("/unread-count", h.unreadCount)
	r.Post("/{notificationID}/read", h.markRead)
	r.Post("/read-all", h.markAllRead)
	r.Get("/preferences", h.preferences)
	r.Patch("/preferences", h.updatePreferences)
	r.Get("/devices", h.listDevices)
	r.Post("/devices", h.registerDevice)
	r.Delete("/devices/{deviceID}", h.revokeDevice)
	r.Get("/push-key", h.pushKey)
	r.Get("/announcements", h.announcements)
	r.Post("/announcements", h.announce)
	r.Get("/announcements/{annID}", h.announcement)
	r.Post("/announcements/{annID}/ack", h.ack)
	r.Post("/announcements/{annID}/remind", h.remind)
}

func (h *handler) pushKey(w http.ResponseWriter, r *http.Request) {
	httpx.OK(w, map[string]string{"public_key": h.svc.PushKey()})
}

func (h *handler) announcements(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Announcements(r.Context(), r.URL.Query().Get("box"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, out)
}

func (h *handler) announce(w http.ResponseWriter, r *http.Request) {
	var in AnnounceInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	a, err := h.svc.Announce(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, a)
}

func (h *handler) announcement(w http.ResponseWriter, r *http.Request) {
	a, err := h.svc.Announcement(r.Context(), chi.URLParam(r, "annID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, a)
}

func (h *handler) ack(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Ack(r.Context(), chi.URLParam(r, "annID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) remind(w http.ResponseWriter, r *http.Request) {
	n, err := h.svc.Remind(r.Context(), chi.URLParam(r, "annID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]int{"reminded": n})
}

func (h *handler) preferences(w http.ResponseWriter, r *http.Request) {
	p, err := h.svc.Preferences(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, prefsDTO(p))
}
func (h *handler) updatePreferences(w http.ResponseWriter, r *http.Request) {
	var in preferencesReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	p, err := h.svc.UpdatePreferences(r.Context(), in.InAppMessages, in.PushMessages, in.EmailDigest)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, prefsDTO(p))
}
func prefsDTO(p Preferences) map[string]any {
	return map[string]any{"in_app_messages": p.InAppMessages, "push_messages": p.PushMessages, "email_digest": p.EmailDigest, "updated_at": p.UpdatedAt}
}
func deviceDTO(d PushDevice) map[string]any {
	return map[string]any{"id": d.ID, "platform": d.Platform, "provider": d.Provider, "device_label": d.DeviceLabel, "last_seen_at": d.LastSeenAt, "revoked_at": d.RevokedAt, "created_at": d.CreatedAt}
}
func (h *handler) registerDevice(w http.ResponseWriter, r *http.Request) {
	var in deviceReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	d, err := h.svc.RegisterDevice(r.Context(), in.Platform, in.Provider, in.PushToken, in.DeviceLabel)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, deviceDTO(d))
}
func (h *handler) listDevices(w http.ResponseWriter, r *http.Request) {
	ds, err := h.svc.ListDevices(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]map[string]any, 0, len(ds))
	for _, d := range ds {
		out = append(out, deviceDTO(d))
	}
	httpx.OK(w, out)
}
func (h *handler) revokeDevice(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.RevokeDevice(r.Context(), chi.URLParam(r, "deviceID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) list(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	rows, err := h.svc.List(r.Context(), r.URL.Query().Get("box"), r.URL.Query().Get("before"), limit)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]notificationDTO, 0, len(rows))
	for _, n := range rows {
		out = append(out, toDTO(n))
	}
	httpx.OK(w, out)
}

func (h *handler) unreadCount(w http.ResponseWriter, r *http.Request) {
	count, todo, fyi, err := h.svc.UnreadCount(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]int{"count": count, "todo": todo, "fyi": fyi})
}

func (h *handler) markRead(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.MarkRead(r.Context(), chi.URLParam(r, "notificationID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) markAllRead(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.MarkAllRead(r.Context()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}
