package forms

import (
	"reflect"
	"testing"
)

func TestFormToBaseMapping(t *testing.T) {
	schema := []FormField{
		{ID: "q1", Label: "Họ tên", Type: "text"},
		{ID: "q2", Label: "Số người", Type: "number"},
		{ID: "q3", Label: "Bữa ăn", Type: "single_choice", Options: []string{"Chay", "Mặn"}},
		{ID: "q4", Label: "Hoạt động", Type: "multiple_choice", Options: []string{"Bơi", "Leo núi"}},
		{ID: "q5", Label: "Ghi chú", Type: "textarea"},
	}
	// The table already has a "họ tên " column (case and spaces differ) and an unrelated one.
	existing := []TableField{{ID: "f0", Name: " họ tên ", Type: "TEXT"}, {ID: "fx", Name: "Khác", Type: "TEXT"}}

	add := missingFields(schema, existing)
	if len(add) != 4 || add[0].Name != "Số người" || add[0].Type != "NUMBER" || add[1].Type != "SINGLE_SELECT" ||
		add[2].Type != "MULTI_SELECT" || add[3].Type != "LONG_TEXT" {
		t.Fatalf("missing fields: %+v", add)
	}
	if want := []TableOption{{"o1", "Chay"}, {"o2", "Mặn"}}; !reflect.DeepEqual(add[1].Options, want) {
		t.Fatalf("select options: %+v", add[1].Options)
	}

	fields := append(existing, TableField{ID: "f2", Name: "Số người", Type: "NUMBER"},
		TableField{ID: "f3", Name: "Bữa ăn", Type: "SINGLE_SELECT", Options: add[1].Options},
		TableField{ID: "f4", Name: "Hoạt động", Type: "MULTI_SELECT", Options: add[2].Options})
	got := toRecord(schema, fields, map[string]any{
		"q1": "Lan", "q2": "3", "q3": "Mặn", "q4": []any{"Leo núi", "Bơi"}, "q5": "không có cột",
	})
	want := map[string]any{"f0": "Lan", "f2": 3.0, "f3": "o2", "f4": []string{"o2", "o1"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("record:\n got %#v\nwant %#v", got, want)
	}

	// A number column fed text, or a choice the column does not offer, is left empty.
	got = toRecord(schema, []TableField{{ID: "n", Name: "Họ tên", Type: "NUMBER"}, {ID: "s", Name: "Bữa ăn", Type: "SINGLE_SELECT"}},
		map[string]any{"q1": "Lan", "q3": "Chay"})
	if len(got) != 0 {
		t.Fatalf("mismatched types should be skipped: %#v", got)
	}
}
