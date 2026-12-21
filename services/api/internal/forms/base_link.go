package forms

import (
	"context"
	"fmt"
	"log/slog"
	"strconv"
	"strings"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/reqctx"
)

// Tables is the slice of Base a form writes its responses into. The app wires it to the base
// service. Fields and AddField run as the caller; CreateRecord runs as actorID.
type Tables interface {
	Fields(ctx context.Context, tableID string) ([]TableField, error)
	AddField(ctx context.Context, tableID string, f TableField) error
	CreateRecord(ctx context.Context, tenantID, actorID, tableID string, data map[string]any) error
}

type TableField struct {
	ID      string
	Name    string
	Type    string // Base field type: TEXT, LONG_TEXT, NUMBER, DATE, SINGLE_SELECT, MULTI_SELECT, ...
	Options []TableOption
}

type TableOption struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type LinkBaseInput struct {
	TableID string `json:"table_id"`
}

// baseType is the Base column a form question becomes.
func baseType(q FormField) string {
	switch q.Type {
	case "textarea":
		return "LONG_TEXT"
	case "number", "rating":
		return "NUMBER"
	case "date":
		return "DATE"
	case "single_choice":
		return "SINGLE_SELECT"
	case "multiple_choice":
		return "MULTI_SELECT"
	}
	return "TEXT"
}

func norm(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

// missingFields are the Base columns to add so every question has a column of the same name.
func missingFields(schema []FormField, fields []TableField) []TableField {
	have := map[string]bool{}
	for _, f := range fields {
		have[norm(f.Name)] = true
	}
	var out []TableField
	for _, q := range schema {
		if strings.TrimSpace(q.Label) == "" || have[norm(q.Label)] {
			continue
		}
		have[norm(q.Label)] = true
		f := TableField{Name: strings.TrimSpace(q.Label), Type: baseType(q)}
		if f.Type == "SINGLE_SELECT" || f.Type == "MULTI_SELECT" {
			for i, o := range q.Options {
				f.Options = append(f.Options, TableOption{ID: "o" + strconv.Itoa(i+1), Name: o})
			}
		}
		out = append(out, f)
	}
	return out
}

// toRecord turns one response into Base cell values keyed by field id. A question goes to the column
// with the same name (case and spaces ignored); a value the column cannot hold is left out.
func toRecord(schema []FormField, fields []TableField, answers map[string]any) map[string]any {
	byName := map[string]TableField{}
	for _, f := range fields {
		byName[norm(f.Name)] = f
	}
	out := map[string]any{}
	for _, q := range schema {
		col, ok := byName[norm(q.Label)]
		v := answers[q.ID]
		if !ok || v == nil || fmt.Sprint(v) == "" {
			continue
		}
		if cell, ok := toCell(col, v); ok {
			out[col.ID] = cell
		}
	}
	return out
}

func toCell(col TableField, v any) (any, bool) {
	list := toStrings(v)
	optionID := func(name string) string {
		for _, o := range col.Options {
			if norm(o.Name) == norm(name) {
				return o.ID
			}
		}
		return ""
	}
	switch col.Type {
	case "NUMBER":
		n, ok := asNumber(v)
		return n, ok
	case "BOOLEAN":
		b, ok := v.(bool)
		return b, ok
	case "SINGLE_SELECT":
		id := optionID(list[0])
		return id, id != ""
	case "MULTI_SELECT":
		ids := []string{}
		for _, s := range list {
			if id := optionID(s); id != "" {
				ids = append(ids, id)
			}
		}
		return ids, len(ids) > 0
	}
	return strings.Join(list, ", "), true
}

// LinkBase sends every new response of the form into a Base table, adding the columns it lacks.
// An empty table id unlinks.
func (s *Service) LinkBase(ctx context.Context, formID string, in LinkBaseInput) (Form, error) {
	tid := reqctx.TenantID(ctx)
	f, err := s.store.formByID(ctx, tid, formID)
	if err != nil {
		return Form{}, wrap(err)
	}
	if !s.isAdminOrCreator(ctx, f.CreatorID) {
		return Form{}, apperr.Forbidden
	}
	if in.TableID != "" {
		if s.tables == nil {
			return Form{}, apperr.Internal.WithCause(fmt.Errorf("base is not wired"))
		}
		fields, err := s.tables.Fields(ctx, in.TableID)
		if err != nil {
			return Form{}, err
		}
		for _, add := range missingFields(f.Schema, fields) {
			if err := s.tables.AddField(ctx, in.TableID, add); err != nil {
				return Form{}, err
			}
		}
	}
	f.Settings.BaseTableID = in.TableID
	if err := s.store.updateForm(ctx, f); err != nil {
		return Form{}, wrap(err)
	}
	return s.FormByID(ctx, formID)
}

// afterSubmit copies the response into the linked Base table and tells automations about it.
// shortcut: a failed Base write is only logged, not retried; add an outbox when people depend on it.
func (s *Service) afterSubmit(ctx context.Context, f Form, resp FormResponse) {
	if f.Settings.BaseTableID != "" && s.tables != nil {
		fields, err := s.tables.Fields(ctx, f.Settings.BaseTableID)
		if err == nil {
			err = s.tables.CreateRecord(ctx, f.TenantID, f.CreatorID, f.Settings.BaseTableID, toRecord(f.Schema, fields, resp.Answers))
		}
		if err != nil {
			slog.WarnContext(ctx, "form to base", "form", f.ID, "err", err)
		}
	}
	if s.bus != nil {
		var sum []string
		for _, q := range f.Schema {
			if v, ok := resp.Answers[q.ID]; ok && v != nil && fmt.Sprint(v) != "" {
				sum = append(sum, q.Label+": "+strings.Join(toStrings(v), ", "))
			}
		}
		s.bus.Publish(ctx, events.Event{
			Type: "form.submitted", TenantID: f.TenantID,
			Actor:    events.Actor{ID: reqctx.UserID(ctx), Kind: "user"},
			Resource: events.Resource{Type: "form_response", ID: resp.ID},
			Payload: map[string]any{
				"form_id": f.ID, "form_title": f.Title, "response_id": resp.ID,
				"respondent_name": resp.RespondentName, "answers": resp.Answers, "summary": strings.Join(sum, "\n"),
			},
		})
	}
}

func toStrings(v any) []string {
	if arr, ok := v.([]any); ok {
		out := make([]string, 0, len(arr))
		for _, x := range arr {
			out = append(out, fmt.Sprint(x))
		}
		return out
	}
	return []string{fmt.Sprint(v)}
}
