package base

import (
	"encoding/json"
	"fmt"
	"strings"
)

// ViewConfig is the JSONB blob stored on a view row.
type ViewConfig struct {
	Filters        []Filter `json:"filters"`
	Sorts          []Sort   `json:"sorts"`
	GroupByFieldID string   `json:"group_by_field_id"`
	HiddenFieldIDs []string `json:"hidden_field_ids"`
}

type Filter struct {
	FieldID string `json:"field_id"`
	Op      string `json:"op"`
	Value   any    `json:"value"`
}

type Sort struct {
	FieldID   string `json:"field_id"`
	Direction string `json:"direction"` // asc | desc
}

func parseViewConfig(raw []byte) ViewConfig {
	var c ViewConfig
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &c)
	}
	return c
}

// sqlCast returns the SQL expression that extracts a field's value from the
// record's data JSONB in the right type for comparison/ordering.
func sqlCast(fieldID, fieldType string) string {
	col := fmt.Sprintf("(data->>'%s')", escapeKey(fieldID))
	switch fieldType {
	case "NUMBER":
		return "NULLIF(" + col + ", '')::numeric"
	case "BOOLEAN":
		return "NULLIF(" + col + ", '')::boolean"
	case "DATE", "DATETIME":
		return "NULLIF(" + col + ", '')::timestamptz"
	default:
		return col
	}
}

// escapeKey guards against a quote in a field id (ids are ULIDs, so this is
// belt-and-braces).
func escapeKey(k string) string { return strings.ReplaceAll(k, "'", "''") }

// buildWhere appends filter clauses to args and returns the SQL fragment
// (without a leading AND). fieldTypes maps field id -> type.
func buildWhere(filters []Filter, fieldTypes map[string]string, args *[]any) string {
	var parts []string
	for _, f := range filters {
		ft, ok := fieldTypes[f.FieldID]
		if !ok {
			continue // unknown field — ignore rather than error
		}
		key := escapeKey(f.FieldID)
		textCol := fmt.Sprintf("(data->>'%s')", key)
		typed := sqlCast(f.FieldID, ft)

		switch f.Op {
		case "is_empty":
			parts = append(parts, fmt.Sprintf("(%s IS NULL OR %s = '' OR data->'%s' = '[]'::jsonb)", textCol, textCol, key))
		case "is_not_empty":
			parts = append(parts, fmt.Sprintf("(%s IS NOT NULL AND %s <> '' AND data->'%s' <> '[]'::jsonb)", textCol, textCol, key))
		case "eq", "ne", "gt", "gte", "lt", "lte":
			op := map[string]string{"eq": "=", "ne": "<>", "gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[f.Op]
			*args = append(*args, filterValue(ft, f.Value))
			parts = append(parts, fmt.Sprintf("%s %s $%d", typed, op, len(*args)))
		case "contains":
			if ft == "MULTI_SELECT" || ft == "USERS" {
				b, _ := json.Marshal([]any{f.Value})
				*args = append(*args, string(b))
				parts = append(parts, fmt.Sprintf("data->'%s' @> $%d::jsonb", key, len(*args)))
			} else {
				*args = append(*args, fmt.Sprintf("%v", f.Value))
				parts = append(parts, fmt.Sprintf("%s ILIKE '%%' || $%d || '%%'", textCol, len(*args)))
			}
		}
	}
	return strings.Join(parts, " AND ")
}

func filterValue(fieldType string, v any) any {
	switch fieldType {
	case "NUMBER", "BOOLEAN":
		return v // pgx encodes float64/bool fine, comparison is against a cast column
	default:
		return fmt.Sprintf("%v", v)
	}
}

// buildOrderBy returns an ORDER BY clause (without the keyword) that always ends
// with a stable tiebreaker.
func buildOrderBy(sorts []Sort, fieldTypes map[string]string) string {
	var parts []string
	for _, s := range sorts {
		ft, ok := fieldTypes[s.FieldID]
		if !ok {
			continue
		}
		dir := "ASC"
		if strings.EqualFold(s.Direction, "desc") {
			dir = "DESC"
		}
		parts = append(parts, fmt.Sprintf("%s %s NULLS LAST", sqlCast(s.FieldID, ft), dir))
	}
	parts = append(parts, "position ASC", "id ASC")
	return strings.Join(parts, ", ")
}
