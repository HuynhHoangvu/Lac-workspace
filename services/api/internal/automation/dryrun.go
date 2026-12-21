package automation

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/lark-platform/api/shared/reqctx"
)

// DryRunResult is what a run would do with the given data. Nothing is sent, written or stored.
type DryRunResult struct {
	Status string     `json:"status"` // success (every step would run), skipped (a condition stops it), failed
	Steps  []logEntry `json:"steps"`
}

// DryRun walks the saved steps, or the given unsaved ones, against sample trigger data.
func (s *Service) DryRun(ctx context.Context, autoID string, data map[string]any, unsaved []StepInput) (DryRunResult, error) {
	if _, err := s.store.automationByID(ctx, reqctx.TenantID(ctx), autoID); err != nil {
		return DryRunResult{}, err
	}
	var steps []Step
	if unsaved != nil {
		for i, si := range unsaved {
			steps = append(steps, Step{Position: i, Kind: si.Kind, Config: si.Config})
		}
	} else {
		var err error
		if steps, err = s.store.listSteps(ctx, autoID); err != nil {
			return DryRunResult{}, err
		}
	}
	if data == nil {
		data = map[string]any{}
	}
	return dryRun(steps, data), nil
}

func dryRun(steps []Step, data map[string]any) DryRunResult {
	vars := map[string]any{"event": data}
	out := DryRunResult{Status: "success", Steps: []logEntry{}}
	for i, st := range steps {
		switch st.Kind {
		case "condition":
			ok, detail := evalCondition(st.Config, vars)
			out.Steps = append(out.Steps, logEntry{Step: i, Kind: "condition", Result: boolStr(ok), Detail: detail})
			if !ok {
				out.Status = "skipped"
				return out
			}
		case "action":
			detail, err := describeAction(st.Config, vars)
			if err != nil {
				out.Steps = append(out.Steps, logEntry{Step: i, Kind: "action", Result: "error", Detail: err.Error()})
				out.Status = "failed"
				return out
			}
			out.Steps = append(out.Steps, logEntry{Step: i, Kind: "action", Result: "would_run", Detail: detail})
		}
	}
	return out
}

// describeAction says in words what runAction would do, with the {{ }} values filled in.
func describeAction(cfg []byte, vars map[string]any) (string, error) {
	var m map[string]any
	if err := json.Unmarshal(cfg, &m); err != nil {
		return "", fmt.Errorf("cấu hình hành động không hợp lệ")
	}
	get := func(k string) string { return render(str(m[k]), vars) }
	switch str(m["type"]) {
	case "send_message":
		return fmt.Sprintf("Gửi tin nhắn vào hội thoại %s: %q", get("conversation_id"), get("content")), nil
	case "create_record":
		data, _ := m["data"].(map[string]any)
		return fmt.Sprintf("Tạo bản ghi trong bảng %s: %s", get("table_id"), mustJSON(renderMap(data, vars))), nil
	case "create_document":
		return fmt.Sprintf("Tạo tài liệu %q", get("title")), nil
	case "send_email":
		return fmt.Sprintf("Gửi email tới %s, tiêu đề %q", get("to"), get("subject")), nil
	case "call_webhook":
		return fmt.Sprintf("Gọi webhook %s với %s", get("url"), mustJSON(renderMap(mapOr(m["body"]), vars))), nil
	}
	return "", fmt.Errorf("không biết hành động %q", str(m["type"]))
}
