package platform

import (
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/reqctx"
)

type handler struct{ svc *Service }

// adminOnly restricts integration management to workspace OWNER/ADMIN.
func adminOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t, ok := reqctx.TenantFrom(r.Context())
		if !ok || (t.Role != "OWNER" && t.Role != "ADMIN") {
			httpx.Fail(w, r, apperr.Forbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ── DTOs ──────────────────────────────────────────────────────────────────

type createKeyReq struct {
	Name   string   `json:"name" validate:"required,min=1,max=120"`
	Scopes []string `json:"scopes" validate:"required,min=1,dive,required"`
	Role   string   `json:"role" validate:"omitempty,oneof=ADMIN MEMBER GUEST"`
}
type createBotReq struct {
	Name      string   `json:"name" validate:"required,min=1,max=120"`
	AvatarURL *string  `json:"avatar_url" validate:"omitempty,url"`
	Scopes    []string `json:"scopes" validate:"required,min=1,dive,required"`
	Role      string   `json:"role" validate:"omitempty,oneof=ADMIN MEMBER GUEST"`
}
type webhookReq struct {
	URL        string   `json:"url" validate:"required,url"`
	EventTypes []string `json:"event_types" validate:"omitempty,dive,required"`
	Status     string   `json:"status" validate:"omitempty,oneof=active paused"`
}

type keyDTO struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	Prefix     string     `json:"prefix"`
	Scopes     []string   `json:"scopes"`
	LastUsedAt *time.Time `json:"last_used_at"`
	RevokedAt  *time.Time `json:"revoked_at"`
	CreatedAt  time.Time  `json:"created_at"`
}
type botDTO struct {
	ID        string     `json:"id"`
	Name      string     `json:"name"`
	AvatarURL *string    `json:"avatar_url"`
	Scopes    []string   `json:"scopes"`
	RevokedAt *time.Time `json:"revoked_at"`
	CreatedAt time.Time  `json:"created_at"`
}
type webhookDTO struct {
	ID         string    `json:"id"`
	URL        string    `json:"url"`
	Secret     string    `json:"secret"`
	EventTypes []string  `json:"event_types"`
	Status     string    `json:"status"`
	CreatedAt  time.Time `json:"created_at"`
}
type deliveryDTO struct {
	ID             string     `json:"id"`
	EventID        string     `json:"event_id"`
	EventType      string     `json:"event_type"`
	Status         string     `json:"status"`
	Attempt        int        `json:"attempt"`
	ResponseStatus *int       `json:"response_status"`
	NextAttemptAt  time.Time  `json:"next_attempt_at"`
	DeliveredAt    *time.Time `json:"delivered_at"`
	CreatedAt      time.Time  `json:"created_at"`
}

func toKeyDTO(k APIKey) keyDTO {
	return keyDTO{ID: k.ID, Name: k.Name, Prefix: k.Prefix, Scopes: k.Scopes,
		LastUsedAt: k.LastUsedAt, RevokedAt: k.RevokedAt, CreatedAt: k.CreatedAt}
}
func toBotDTO(b Bot) botDTO {
	return botDTO{ID: b.ID, Name: b.Name, AvatarURL: b.AvatarURL, Scopes: b.Scopes,
		RevokedAt: b.RevokedAt, CreatedAt: b.CreatedAt}
}
func toWebhookDTO(w Webhook) webhookDTO {
	return webhookDTO{ID: w.ID, URL: w.URL, Secret: w.Secret, EventTypes: w.EventTypes,
		Status: w.Status, CreatedAt: w.CreatedAt}
}
func toDeliveryDTO(d Delivery) deliveryDTO {
	return deliveryDTO{ID: d.ID, EventID: d.EventID, EventType: d.EventType, Status: d.Status,
		Attempt: d.Attempt, ResponseStatus: d.ResponseStatus, NextAttemptAt: d.NextAttemptAt,
		DeliveredAt: d.DeliveredAt, CreatedAt: d.CreatedAt}
}

// ── handlers ──────────────────────────────────────────────────────────────

func (h *handler) scopes(w http.ResponseWriter, _ *http.Request) { httpx.OK(w, KnownScopes) }

func (h *handler) listKeys(w http.ResponseWriter, r *http.Request) {
	ks, err := h.svc.ListAPIKeys(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]keyDTO, 0, len(ks))
	for _, k := range ks {
		out = append(out, toKeyDTO(k))
	}
	httpx.OK(w, out)
}

func (h *handler) createKey(w http.ResponseWriter, r *http.Request) {
	var in createKeyReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	k, raw, err := h.svc.CreateAPIKey(r.Context(), in.Name, in.Scopes, in.Role)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, map[string]any{"key": toKeyDTO(k), "secret": raw})
}

func (h *handler) revokeKey(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.RevokeAPIKey(r.Context(), chi.URLParam(r, "id")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listBots(w http.ResponseWriter, r *http.Request) {
	bs, err := h.svc.ListBots(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]botDTO, 0, len(bs))
	for _, b := range bs {
		out = append(out, toBotDTO(b))
	}
	httpx.OK(w, out)
}

func (h *handler) createBot(w http.ResponseWriter, r *http.Request) {
	var in createBotReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	b, raw, err := h.svc.CreateBot(r.Context(), in.Name, in.AvatarURL, in.Scopes, in.Role)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, map[string]any{"bot": toBotDTO(b), "token": raw})
}

func (h *handler) revokeBot(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.RevokeBot(r.Context(), chi.URLParam(r, "id")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listWebhooks(w http.ResponseWriter, r *http.Request) {
	ws, err := h.svc.ListWebhooks(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]webhookDTO, 0, len(ws))
	for _, x := range ws {
		out = append(out, toWebhookDTO(x))
	}
	httpx.OK(w, out)
}

func (h *handler) createWebhook(w http.ResponseWriter, r *http.Request) {
	var in webhookReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	x, err := h.svc.CreateWebhook(r.Context(), in.URL, in.EventTypes)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toWebhookDTO(x))
}

func (h *handler) updateWebhook(w http.ResponseWriter, r *http.Request) {
	var in webhookReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	x, err := h.svc.UpdateWebhook(r.Context(), chi.URLParam(r, "id"), in.URL, in.Status, in.EventTypes)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toWebhookDTO(x))
}

func (h *handler) deleteWebhook(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteWebhook(r.Context(), chi.URLParam(r, "id")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listDeliveries(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	ds, err := h.svc.ListDeliveries(r.Context(), chi.URLParam(r, "id"), limit)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]deliveryDTO, 0, len(ds))
	for _, d := range ds {
		out = append(out, toDeliveryDTO(d))
	}
	httpx.OK(w, out)
}

func (h *handler) redeliver(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Redeliver(r.Context(), chi.URLParam(r, "deliveryID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) routes(r chi.Router) {
	r.Route("/integrations", func(g chi.Router) {
		g.Use(adminOnly)
		g.Get("/scopes", h.scopes)

		g.Get("/api-keys", h.listKeys)
		g.Post("/api-keys", h.createKey)
		g.Delete("/api-keys/{id}", h.revokeKey)

		g.Get("/bots", h.listBots)
		g.Post("/bots", h.createBot)
		g.Delete("/bots/{id}", h.revokeBot)

		g.Get("/webhooks", h.listWebhooks)
		g.Post("/webhooks", h.createWebhook)
		g.Patch("/webhooks/{id}", h.updateWebhook)
		g.Delete("/webhooks/{id}", h.deleteWebhook)
		g.Get("/webhooks/{id}/deliveries", h.listDeliveries)
		g.Post("/webhooks/{id}/deliveries/{deliveryID}/redeliver", h.redeliver)
	})
}
