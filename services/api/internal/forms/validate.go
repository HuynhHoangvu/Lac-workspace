package forms

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/lark-platform/api/shared/apperr"
)

const (
	maxAnswerRunes  = 5000
	maxAnswersBytes = 64 << 10
)

// validateAnswers enforces that a stored response conforms to the form's schema: only declared
// fields, a choice taken from the declared options, numbers that are numbers, dates that are dates,
// ratings 1-5, and bounded size. Empty values count as "not answered" (required is checked elsewhere).
func validateAnswers(schema []FormField, answers map[string]any) error {
	if raw, _ := json.Marshal(answers); len(raw) > maxAnswersBytes {
		return apperr.Validation.WithFields(map[string]any{"answers": "too large"})
	}
	fields := make(map[string]FormField, len(schema))
	for _, f := range schema {
		fields[f.ID] = f
	}
	bad := func(id, why string) error { return apperr.Validation.WithFields(map[string]any{id: why}) }

	for id, v := range answers {
		f, ok := fields[id]
		if !ok {
			return bad(id, "unknown field")
		}
		if v == nil || fmt.Sprint(v) == "" {
			continue
		}
		switch f.Type {
		case "text", "textarea":
			s, ok := v.(string)
			if !ok || utf8.RuneCountInString(s) > maxAnswerRunes {
				return bad(id, "must be text up to 5000 characters")
			}
		case "single_choice":
			s, ok := v.(string)
			if !ok || !contains(f.Options, s) {
				return bad(id, "not one of the options")
			}
		case "multiple_choice":
			arr, ok := v.([]any)
			if !ok || len(arr) > len(f.Options) {
				return bad(id, "must be a list of options")
			}
			seen := map[string]bool{}
			for _, x := range arr {
				s, ok := x.(string)
				if !ok || !contains(f.Options, s) || seen[s] {
					return bad(id, "not a valid selection of the options")
				}
				seen[s] = true
			}
		case "number":
			if _, ok := asNumber(v); !ok {
				return bad(id, "must be a number")
			}
		case "rating":
			n, ok := asNumber(v)
			if !ok || n < 1 || n > 5 || n != float64(int(n)) {
				return bad(id, "must be a whole number from 1 to 5")
			}
		case "date":
			s, ok := v.(string)
			if !ok {
				return bad(id, "must be a date")
			}
			if _, err := time.Parse("2006-01-02", s); err != nil {
				if _, err2 := time.Parse(time.RFC3339, s); err2 != nil {
					return bad(id, "must be a date (YYYY-MM-DD)")
				}
			}
		}
	}
	return nil
}

func contains(l []string, v string) bool {
	for _, x := range l {
		if x == v {
			return true
		}
	}
	return false
}

// asNumber accepts JSON numbers and numeric strings (the web form sends number inputs as strings).
func asNumber(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(n), 64)
		return f, err == nil
	}
	return 0, false
}
