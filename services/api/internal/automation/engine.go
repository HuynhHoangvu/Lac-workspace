package automation

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/safehttp"
)

// Actions is the outbound surface the engine drives. Implemented by an adapter
// in the app package that wraps the chat / base / docs services with a
// service-account context (ADR 0008).
type Actions interface {
	SendMessage(ctx context.Context, tenantID, actorID, conversationID, content string) error
	CreateRecord(ctx context.Context, tenantID, actorID, tableID string, data map[string]any) error
	CreateDocument(ctx context.Context, tenantID, actorID, title string) (string, error)
	SendEmail(ctx context.Context, to, subject, body string) error
}

type Engine struct {
	store   *store
	actions Actions
	http    *http.Client
	live    func(ctx context.Context, tenantID string, userIDs []string, topic string)
}

// changed tells the automation's creator and the admins that a run moved, so
// an open run list refreshes without polling.
func (e *Engine) changed(ctx context.Context, a Automation) {
	if e.live == nil {
		return
	}
	to, _ := orgtree.Admins(ctx, e.store.db, a.TenantID)
	if a.CreatedBy != "" {
		to = append(to, a.CreatedBy)
	}
	e.live(ctx, a.TenantID, to, "automation")
}

func newEngine(st *store, a Actions) *Engine {
	return &Engine{store: st, actions: a, http: safehttp.Client(10 * time.Second)}
}

// ── triggers ──────────────────────────────────────────────────────────────

// onEvent is the events.Bus subscriber.
func (e *Engine) onEvent(ctx context.Context, ev events.Event) {
	if ev.TenantID == "" {
		return
	}
	autos, err := e.store.activeByEventType(ctx, ev.TenantID, ev.Type)
	if err != nil || len(autos) == 0 {
		return
	}
	data := toMap(ev.Payload)
	for _, a := range autos {
		_, _ = e.execute(context.Background(), a, data)
	}
}

// RunSchedules fires due schedule automations until ctx is cancelled.
func (e *Engine) RunSchedules(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			due, err := e.store.dueSchedules(ctx)
			if err != nil {
				slog.ErrorContext(ctx, "automation: dueSchedules", "err", err)
				continue
			}
			for _, a := range due {
				_, _ = e.execute(context.Background(), a, map[string]any{"fired_at": time.Now().UTC().Format(time.RFC3339)})
			}
		}
	}
}

// TriggerManual runs an automation now with the given data (webhook trigger and
// "test run" both use this). Returns the run id.
func (e *Engine) TriggerManual(ctx context.Context, a Automation, data map[string]any) (string, error) {
	return e.execute(ctx, a, data)
}

// ── runner ────────────────────────────────────────────────────────────────

type logEntry struct {
	Step   int    `json:"step"`
	Kind   string `json:"kind"`
	Result string `json:"result"`
	Detail string `json:"detail,omitempty"`
}

func (e *Engine) execute(ctx context.Context, a Automation, triggerData map[string]any) (string, error) {
	td, _ := json.Marshal(triggerData)
	runID, err := e.store.startRun(ctx, a.ID, a.TenantID, td)
	if err != nil {
		return "", err
	}
	e.store.touchLastRun(ctx, a.ID)
	e.changed(ctx, a)
	defer e.changed(context.WithoutCancel(ctx), a)

	steps, err := e.store.listSteps(ctx, a.ID)
	if err != nil {
		e.store.finishRun(ctx, runID, "failed", []byte("[]"), "load steps: "+err.Error())
		return runID, err
	}

	vars := map[string]any{"event": triggerData}
	var logs []logEntry

	for i, st := range steps {
		switch st.Kind {
		case "condition":
			ok, detail := evalCondition(st.Config, vars)
			logs = append(logs, logEntry{Step: i, Kind: "condition", Result: boolStr(ok), Detail: detail})
			if !ok {
				e.store.finishRun(ctx, runID, "skipped", mustJSON(logs), "")
				return runID, nil
			}
		case "action":
			out, err := e.runAction(ctx, a, st.Config, vars)
			if err != nil {
				logs = append(logs, logEntry{Step: i, Kind: "action", Result: "error", Detail: err.Error()})
				e.store.finishRun(ctx, runID, "failed", mustJSON(logs), err.Error())
				return runID, err
			}
			vars[fmt.Sprintf("step_%d", i)] = out
			vars["last"] = out
			logs = append(logs, logEntry{Step: i, Kind: "action", Result: "ok"})
		}
	}
	e.store.finishRun(ctx, runID, "success", mustJSON(logs), "")
	return runID, nil
}

func (e *Engine) runAction(ctx context.Context, a Automation, cfg []byte, vars map[string]any) (any, error) {
	var m map[string]any
	if err := json.Unmarshal(cfg, &m); err != nil {
		return nil, fmt.Errorf("bad action config: %w", err)
	}
	typ, _ := m["type"].(string)
	get := func(k string) string { return render(str(m[k]), vars) }

	switch typ {
	case "send_message":
		return nil, e.actions.SendMessage(ctx, a.TenantID, a.CreatedBy, get("conversation_id"), get("content"))
	case "create_record":
		data, _ := m["data"].(map[string]any)
		return nil, e.actions.CreateRecord(ctx, a.TenantID, a.CreatedBy, get("table_id"), renderMap(data, vars))
	case "create_document":
		docID, err := e.actions.CreateDocument(ctx, a.TenantID, a.CreatedBy, get("title"))
		return map[string]any{"document_id": docID}, err
	case "send_email":
		return nil, e.actions.SendEmail(ctx, get("to"), get("subject"), get("body"))
	case "call_webhook":
		return e.callWebhook(ctx, get("url"), renderMap(mapOr(m["body"]), vars))
	default:
		return nil, fmt.Errorf("unknown action type %q", typ)
	}
}

func (e *Engine) callWebhook(ctx context.Context, url string, body map[string]any) (any, error) {
	if !strings.HasPrefix(url, "http://") && !strings.HasPrefix(url, "https://") {
		return nil, fmt.Errorf("call_webhook: url must be http(s)")
	}
	raw, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := e.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 300 {
		return nil, fmt.Errorf("call_webhook: status %d", resp.StatusCode)
	}
	return map[string]any{"status": resp.StatusCode}, nil
}

// ── conditions ────────────────────────────────────────────────────────────

func evalCondition(cfg []byte, vars map[string]any) (bool, string) {
	var c struct {
		Field string `json:"field"`
		Op    string `json:"op"`
		Value any    `json:"value"`
	}
	if err := json.Unmarshal(cfg, &c); err != nil {
		return false, "bad condition config"
	}
	got := lookup(vars, c.Field)
	detail := fmt.Sprintf("%s(%v) %s %v", c.Field, got, c.Op, c.Value)
	switch c.Op {
	case "exists":
		return got != nil, detail
	case "not_exists":
		return got == nil, detail
	case "eq":
		return str(got) == str(c.Value), detail
	case "ne":
		return str(got) != str(c.Value), detail
	case "contains":
		return strings.Contains(str(got), str(c.Value)), detail
	case "gt", "lt":
		a, errA := strconv.ParseFloat(str(got), 64)
		b, errB := strconv.ParseFloat(str(c.Value), 64)
		return errA == nil && errB == nil && (c.Op == "gt" && a > b || c.Op == "lt" && a < b), detail
	default:
		return false, "unknown op " + c.Op
	}
}

// ── helpers ───────────────────────────────────────────────────────────────

var tmplRe = regexp.MustCompile(`\{\{\s*([\w.]+)\s*\}\}`)

// render substitutes {{ path }} references from vars.
func render(s string, vars map[string]any) string {
	return tmplRe.ReplaceAllStringFunc(s, func(m string) string {
		path := tmplRe.FindStringSubmatch(m)[1]
		return str(lookup(vars, path))
	})
}

func renderMap(in map[string]any, vars map[string]any) map[string]any {
	out := make(map[string]any, len(in))
	for k, v := range in {
		if sv, ok := v.(string); ok {
			out[k] = render(sv, vars)
		} else {
			out[k] = v
		}
	}
	return out
}

// lookup walks a dotted path through nested maps.
func lookup(root map[string]any, path string) any {
	var cur any = root
	for _, part := range strings.Split(path, ".") {
		m, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur = m[part]
	}
	return cur
}

func toMap(v any) map[string]any {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	b, err := json.Marshal(v)
	if err != nil {
		return map[string]any{}
	}
	var m map[string]any
	if json.Unmarshal(b, &m) != nil {
		return map[string]any{}
	}
	return m
}

func mapOr(v any) map[string]any {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	return map[string]any{}
}

func str(v any) string {
	switch t := v.(type) {
	case nil:
		return ""
	case string:
		return t
	case float64:
		if t == float64(int64(t)) {
			return fmt.Sprintf("%d", int64(t))
		}
		return fmt.Sprintf("%g", t)
	case bool:
		if t {
			return "true"
		}
		return "false"
	default:
		b, _ := json.Marshal(t)
		return string(b)
	}
}

func boolStr(b bool) string {
	if b {
		return "passed"
	}
	return "not_met"
}

func mustJSON(v any) []byte { b, _ := json.Marshal(v); return b }
