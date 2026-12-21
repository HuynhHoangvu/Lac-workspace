package automation

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/reqctx"
)

type handler struct{ svc *Service }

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

type createReq struct {
	Name          string          `json:"name" validate:"required,min=1,max=120"`
	TriggerType   string          `json:"trigger_type" validate:"required,oneof=event schedule webhook"`
	TriggerConfig json.RawMessage `json:"trigger_config"`
}
type updateReq struct {
	Name          string          `json:"name" validate:"required,min=1,max=120"`
	Status        string          `json:"status" validate:"omitempty,oneof=active paused"`
	TriggerConfig json.RawMessage `json:"trigger_config"`
}
type stepsReq struct {
	Steps []StepInput `json:"steps" validate:"required,dive"`
}

type automationDTO struct {
	ID            string          `json:"id"`
	Name          string          `json:"name"`
	TriggerType   string          `json:"trigger_type"`
	TriggerConfig json.RawMessage `json:"trigger_config"`
	Status        string          `json:"status"`
	LastRunAt     *time.Time      `json:"last_run_at"`
}
type stepDTO struct {
	Kind   string          `json:"kind"`
	Config json.RawMessage `json:"config"`
}
type runDTO struct {
	ID          string          `json:"id"`
	Status      string          `json:"status"`
	TriggerData json.RawMessage `json:"trigger_data"`
	Log         json.RawMessage `json:"log"`
	Error       *string         `json:"error"`
	StartedAt   time.Time       `json:"started_at"`
	FinishedAt  *time.Time      `json:"finished_at"`
}

func toAutomationDTO(a Automation) automationDTO {
	return automationDTO{ID: a.ID, Name: a.Name, TriggerType: a.TriggerType,
		TriggerConfig: a.TriggerConfig, Status: a.Status, LastRunAt: a.LastRunAt}
}

// ── handlers ──────────────────────────────────────────────────────────────

func (h *handler) list(w http.ResponseWriter, r *http.Request) {
	as, err := h.svc.List(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]automationDTO, 0, len(as))
	for _, a := range as {
		out = append(out, toAutomationDTO(a))
	}
	httpx.OK(w, out)
}

func (h *handler) create(w http.ResponseWriter, r *http.Request) {
	var in createReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	a, err := h.svc.Create(r.Context(), CreateInput(in))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toAutomationDTO(a))
}

func (h *handler) get(w http.ResponseWriter, r *http.Request) {
	a, steps, err := h.svc.Get(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	sd := make([]stepDTO, 0, len(steps))
	for _, s := range steps {
		sd = append(sd, stepDTO{Kind: s.Kind, Config: s.Config})
	}
	httpx.OK(w, map[string]any{"automation": toAutomationDTO(a), "steps": sd})
}

func (h *handler) update(w http.ResponseWriter, r *http.Request) {
	var in updateReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	a, err := h.svc.Update(r.Context(), chi.URLParam(r, "id"), in.Name, in.Status, in.TriggerConfig)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toAutomationDTO(a))
}

func (h *handler) del(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Delete(r.Context(), chi.URLParam(r, "id")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) setSteps(w http.ResponseWriter, r *http.Request) {
	var in stepsReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.SetSteps(r.Context(), chi.URLParam(r, "id"), in.Steps); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) runs(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	rs, err := h.svc.ListRuns(r.Context(), chi.URLParam(r, "id"), limit)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]runDTO, 0, len(rs))
	for _, x := range rs {
		out = append(out, runDTO{ID: x.ID, Status: x.Status, TriggerData: x.TriggerData,
			Log: x.Log, Error: x.Error, StartedAt: x.StartedAt, FinishedAt: x.FinishedAt})
	}
	httpx.OK(w, out)
}

func (h *handler) trigger(w http.ResponseWriter, r *http.Request) {
	// The body is free-form JSON that becomes the trigger's event data; an
	// empty or non-object body is treated as {}.
	var data map[string]any
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&data)
	runID, err := h.svc.Trigger(r.Context(), chi.URLParam(r, "id"), data)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"run_id": runID})
}

func (h *handler) dryRun(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Data  map[string]any `json:"data"`
		Steps []StepInput    `json:"steps"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.DryRun(r.Context(), chi.URLParam(r, "id"), in.Data, in.Steps)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) routes(r chi.Router) {
	r.Route("/automations", func(g chi.Router) {
		g.Get("/", h.list)
		g.Get("/{id}", h.get)
		g.Get("/{id}/runs", h.runs)
		g.Post("/{id}/trigger", h.trigger)
		g.Post("/{id}/dry-run", h.dryRun)

		g.Group(func(ad chi.Router) {
			ad.Use(adminOnly)
			ad.Post("/", h.create)
			ad.Patch("/{id}", h.update)
			ad.Delete("/{id}", h.del)
			ad.Put("/{id}/steps", h.setSteps)
		})
	})
}
