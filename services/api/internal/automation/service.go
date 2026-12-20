// Package automation is the workflow engine: a trigger starts a run that walks
// an ordered list of condition / action steps (blueprint §28-29). External
// systems such as n8n drive it through the webhook trigger plus the Phase-5
// REST + bot APIs (blueprint §29).
package automation

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/reqctx"
)

type Service struct {
	store  *store
	engine *Engine
}

var triggerTypes = map[string]bool{"event": true, "schedule": true, "webhook": true}

var actionTypes = map[string]bool{
	"send_message": true, "create_record": true, "create_document": true,
	"send_email": true, "call_webhook": true,
}

// ── automations ───────────────────────────────────────────────────────────

type CreateInput struct {
	Name          string
	TriggerType   string
	TriggerConfig json.RawMessage
}

func (s *Service) Create(ctx context.Context, in CreateInput) (Automation, error) {
	if strings.TrimSpace(in.Name) == "" {
		return Automation{}, apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	if !triggerTypes[in.TriggerType] {
		return Automation{}, apperr.Validation.WithFields(map[string]any{"trigger_type": "event|schedule|webhook"})
	}
	cfg := in.TriggerConfig
	if len(cfg) == 0 {
		cfg = json.RawMessage("{}")
	}
	return s.store.createAutomation(ctx, Automation{
		TenantID: reqctx.TenantID(ctx), Name: in.Name, TriggerType: in.TriggerType,
		TriggerConfig: cfg, CreatedBy: reqctx.UserID(ctx),
	})
}

func (s *Service) List(ctx context.Context) ([]Automation, error) {
	return s.store.listAutomations(ctx, reqctx.TenantID(ctx))
}

func (s *Service) Get(ctx context.Context, autoID string) (Automation, []Step, error) {
	a, err := s.store.automationByID(ctx, reqctx.TenantID(ctx), autoID)
	if err != nil {
		return Automation{}, nil, err
	}
	steps, err := s.store.listSteps(ctx, autoID)
	return a, steps, err
}

func (s *Service) Update(ctx context.Context, autoID, name, status string, triggerConfig json.RawMessage) (Automation, error) {
	if status != "active" && status != "paused" {
		status = "active"
	}
	if len(triggerConfig) == 0 {
		triggerConfig = json.RawMessage("{}")
	}
	return s.store.updateAutomation(ctx, reqctx.TenantID(ctx), autoID, name, status, triggerConfig)
}

func (s *Service) Delete(ctx context.Context, autoID string) error {
	return s.store.deleteAutomation(ctx, reqctx.TenantID(ctx), autoID)
}

// ── steps ─────────────────────────────────────────────────────────────────

type StepInput struct {
	Kind   string          `json:"kind"`
	Config json.RawMessage `json:"config"`
}

func (s *Service) SetSteps(ctx context.Context, autoID string, in []StepInput) error {
	tenantID := reqctx.TenantID(ctx)
	if _, err := s.store.automationByID(ctx, tenantID, autoID); err != nil {
		return err
	}
	steps := make([]Step, 0, len(in))
	for i, si := range in {
		if si.Kind != "condition" && si.Kind != "action" {
			return apperr.Validation.WithFields(map[string]any{"steps": "kind must be condition|action"})
		}
		if si.Kind == "action" {
			var m struct {
				Type string `json:"type"`
			}
			_ = json.Unmarshal(si.Config, &m)
			if !actionTypes[m.Type] {
				return apperr.Validation.WithFields(map[string]any{"steps": "unknown action type at " + strconv.Itoa(i)})
			}
		}
		cfg := si.Config
		if len(cfg) == 0 {
			cfg = json.RawMessage("{}")
		}
		steps = append(steps, Step{Position: i, Kind: si.Kind, Config: cfg})
	}
	return s.store.replaceSteps(ctx, tenantID, autoID, steps)
}

// ── runs ──────────────────────────────────────────────────────────────────

func (s *Service) ListRuns(ctx context.Context, autoID string, limit int) ([]Run, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	if _, err := s.store.automationByID(ctx, reqctx.TenantID(ctx), autoID); err != nil {
		return nil, err
	}
	return s.store.listRuns(ctx, reqctx.TenantID(ctx), autoID, limit)
}

// Trigger runs an automation now with the supplied data. Used by the inbound
// webhook trigger and by "test run".
func (s *Service) Trigger(ctx context.Context, autoID string, data map[string]any) (string, error) {
	a, err := s.store.automationByID(ctx, reqctx.TenantID(ctx), autoID)
	if err != nil {
		return "", err
	}
	if data == nil {
		data = map[string]any{}
	}
	return s.engine.TriggerManual(ctx, a, data)
}

// EventHandler is registered on the events.Bus by the module wiring.
func (s *Service) EventHandler() events.Handler { return s.engine.onEvent }

// RunSchedules blocks until ctx is cancelled, firing due schedule automations.
func (s *Service) RunSchedules(ctx context.Context) { s.engine.RunSchedules(ctx) }
