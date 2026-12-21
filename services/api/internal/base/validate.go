package base

import (
	"encoding/json"
	"net/mail"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
)

// cleanData checks each value against its field's type and returns what to store. null clears a cell.
// Text that reads as a number is stored as a number, and a select option may be given by name
// (automations fill templates as text). Keys that are not fields are kept as they are.
func cleanData(raw json.RawMessage, fields []Field) (json.RawMessage, error) {
	var in map[string]any
	if err := json.Unmarshal(raw, &in); err != nil {
		return nil, apperr.Validation.WithFields(map[string]any{"data": "phải là một đối tượng JSON"})
	}
	byID := make(map[string]Field, len(fields))
	for _, f := range fields {
		byID[f.ID] = f
	}
	bad := map[string]any{}
	var msgs []string
	for k, v := range in {
		f, ok := byID[k]
		if !ok || v == nil {
			continue
		}
		out, msg := cleanValue(f, v)
		if msg != "" {
			bad[k] = f.Name + ": " + msg
			msgs = append(msgs, f.Name+": "+msg)
			continue
		}
		in[k] = out
	}
	if len(bad) > 0 {
		sort.Strings(msgs)
		return nil, apperr.Validation.WithMessage(strings.Join(msgs, "; ")).WithFields(bad)
	}
	return json.Marshal(in)
}

func cleanValue(f Field, v any) (any, string) {
	switch f.Type {
	case "NUMBER":
		switch x := v.(type) {
		case float64:
			return x, ""
		case string:
			if strings.TrimSpace(x) == "" {
				return nil, ""
			}
			if n, err := strconv.ParseFloat(strings.TrimSpace(x), 64); err == nil {
				return n, ""
			}
		}
		return nil, "phải là số"
	case "BOOLEAN":
		if _, ok := v.(bool); ok {
			return v, ""
		}
		return nil, "phải là đúng hoặc sai"
	case "DATE", "DATETIME":
		s, _ := v.(string)
		if s == "" {
			return nil, ""
		}
		if _, err := time.Parse("2006-01-02", s); err == nil {
			return s, ""
		}
		if _, err := time.Parse(time.RFC3339, s); err == nil {
			return s, ""
		}
		return nil, "phải là ngày (YYYY-MM-DD)"
	case "EMAIL":
		s, _ := v.(string)
		s = strings.TrimSpace(s)
		if s == "" {
			return nil, ""
		}
		if a, err := mail.ParseAddress(s); err == nil && a.Address == s {
			return s, ""
		}
		return nil, "email không hợp lệ"
	case "SINGLE_SELECT":
		s, _ := v.(string)
		if s == "" {
			return nil, ""
		}
		if id := optionID(f, s); id != "" {
			return id, ""
		}
		return nil, "không có lựa chọn \"" + s + "\""
	case "MULTI_SELECT":
		list, ok := v.([]any)
		if !ok {
			return nil, "phải là danh sách lựa chọn"
		}
		out := make([]any, 0, len(list))
		for _, item := range list {
			s, _ := item.(string)
			id := optionID(f, s)
			if id == "" {
				return nil, "không có lựa chọn \"" + s + "\""
			}
			out = append(out, id)
		}
		return out, ""
	}
	return v, ""
}

// optionID finds a select option by id, then by name; "" when there is none.
func optionID(f Field, s string) string {
	var cfg struct {
		Options []struct{ ID, Name string } `json:"options"`
	}
	_ = json.Unmarshal(f.Config, &cfg)
	for _, o := range cfg.Options {
		if o.ID == s {
			return o.ID
		}
	}
	for _, o := range cfg.Options {
		if strings.EqualFold(o.Name, s) {
			return o.ID
		}
	}
	return ""
}
