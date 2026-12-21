package tests

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/lark-platform/api/internal/notifications"
	"github.com/lark-platform/api/internal/okr"
)

// okrBell is the app's OKR notifier, rebuilt here because the app's adapter is unexported.
type okrBell struct{ svc *notifications.Service }

func (n okrBell) Notify(ctx context.Context, tid string, uids []string, key, typ, title, body, rid string, data map[string]any) error {
	return n.svc.Notify(ctx, notifications.Note{TenantID: tid, UserIDs: uids, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "okr_objective", ResourceID: rid, Data: data})
}

// Owners of key results nobody has updated for a week get one bell a week, linking to the OKR.
func TestIntegrationOKRWeeklyReminder(t *testing.T) {
	srv, spy, pool := setup(t)
	alice, bob, _, aliceID, bobID := seedWorkspace(t, srv, spy)
	now := time.Now()
	cycle := dataMap(want(t, alice, 201, "POST", "/okr/cycles", map[string]any{"title": "Năm", "status": "active",
		"start_date": now.AddDate(0, -1, 0).Format("2006-01-02"), "end_date": now.AddDate(0, 2, 0).Format("2006-01-02")}))["id"].(string)
	obj := dataMap(want(t, alice, 201, "POST", "/okr/objectives", map[string]any{"cycle_id": cycle, "title": "Tăng trưởng", "level": "company"}))["id"].(string)
	stale := dataMap(want(t, alice, 201, "POST", "/okr/key-results", map[string]any{"objective_id": obj, "title": "Doanh thu",
		"type": "number", "target_value": 100, "owner_id": bobID}))["id"].(string)
	want(t, alice, 201, "POST", "/okr/key-results", map[string]any{"objective_id": obj, "title": "Mới tạo",
		"type": "number", "target_value": 100, "owner_id": aliceID})
	if _, err := pool.Exec(context.Background(), `UPDATE okr_key_results SET created_at = now() - interval '8 days' WHERE id = $1`, stale); err != nil {
		t.Fatal(err)
	}

	svc := okr.New(okr.Deps{DB: pool, Notifier: okrBell{notifications.New(notifications.Deps{DB: pool})}})
	reminders := func(c *client) (n int, link string) {
		for _, x := range dataList(want(t, c, 200, "GET", "/notifications", nil)) {
			if m := x.(map[string]any); m["type"] == "okr.reminder" {
				n++
				link, _ = m["data"].(map[string]any)["link"].(string)
			}
		}
		return
	}
	svc.RemindOnce(context.Background(), now)
	svc.RemindOnce(context.Background(), now) // same week: nothing new
	if n, link := reminders(bob); n != 1 || link != "/okr?objective="+obj {
		t.Fatalf("bob has %d reminders (link %q), want 1 to the objective", n, link)
	}
	if n, _ := reminders(alice); n != 0 {
		t.Fatalf("a key result created today must not be nagged, alice has %d", n)
	}

	// Bob checks in: no reminder while it is fresh, a new one once a week has gone by again.
	want(t, bob, 201, "POST", "/okr/key-results/"+stale+"/checkins", map[string]any{"new_value": 20, "confidence": 7})
	svc.RemindOnce(context.Background(), now.AddDate(0, 0, 3))
	if n, _ := reminders(bob); n != 1 {
		t.Fatalf("checked in 3 days ago, still %d reminders", n)
	}
	svc.RemindOnce(context.Background(), now.AddDate(0, 0, 8))
	if n, _ := reminders(bob); n != 2 {
		t.Fatalf("a week after the check-in bob has %d reminders, want 2", n)
	}
}

// A form linked to a Base table adds the columns it lacks and writes each response as a record,
// and form.submitted reaches automations.
func TestIntegrationFormToBase(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, bob, _, _, _ := seedWorkspace(t, srv, spy)

	baseID := dataMap(want(t, alice, 201, "POST", "/bases", map[string]any{"name": "Sự kiện"}))["id"].(string)
	td := dataMap(want(t, alice, 201, "POST", "/bases/"+baseID+"/tables", map[string]any{"name": "Đăng ký"}))
	tableID := td["table"].(map[string]any)["id"].(string)
	view := td["view"].(map[string]any)["id"].(string)

	form := dataMap(want(t, alice, 201, "POST", "/forms", map[string]any{"title": "Đăng ký dã ngoại", "schema": []any{
		map[string]any{"id": "q1", "label": "Số người", "type": "number", "required": true},
		map[string]any{"id": "q2", "label": "Bữa ăn", "type": "single_choice", "options": []string{"Chay", "Mặn"}},
	}}))
	formID := form["id"].(string)

	auto := dataMap(want(t, alice, 201, "POST", "/automations", map[string]any{"name": "Biểu mẫu mới",
		"trigger_type": "event", "trigger_config": map[string]any{"event_type": "form.submitted"}}))["id"].(string)
	want(t, alice, 204, "PUT", "/automations/"+auto+"/steps", map[string]any{"steps": []any{
		map[string]any{"kind": "action", "config": map[string]any{"type": "create_document", "title": "{{event.form_title}}"}},
	}})

	want(t, bob, 403, "PUT", "/forms/"+formID+"/base-table", map[string]any{"table_id": tableID})
	linked := dataMap(want(t, alice, 200, "PUT", "/forms/"+formID+"/base-table", map[string]any{"table_id": tableID}))
	if linked["settings"].(map[string]any)["base_table_id"] != tableID {
		t.Fatalf("link not saved: %v", linked["settings"])
	}
	// Saving the form's settings from the editor must not drop or retarget the link.
	want(t, alice, 200, "PATCH", "/forms/"+formID, map[string]any{"settings": map[string]any{"base_table_id": "other", "require_login": true}})
	if s := dataMap(want(t, alice, 200, "GET", "/forms/"+formID, nil))["settings"].(map[string]any); s["base_table_id"] != tableID {
		t.Fatalf("settings update changed the link: %v", s)
	}

	cols := map[string]map[string]any{}
	for _, f := range dataList(want(t, alice, 200, "GET", "/tables/"+tableID+"/fields", nil)) {
		cols[f.(map[string]any)["name"].(string)] = f.(map[string]any)
	}
	if cols["Số người"]["type"] != "NUMBER" || cols["Bữa ăn"]["type"] != "SINGLE_SELECT" {
		t.Fatalf("columns not added: %v", cols)
	}

	want(t, bob, 201, "POST", "/forms/"+formID+"/responses", map[string]any{"answers": map[string]any{"q1": "4", "q2": "Mặn"}})
	rows := dataList(want(t, alice, 200, "GET", "/views/"+view+"/records", nil))
	if len(rows) != 1 {
		t.Fatalf("records = %d, want 1", len(rows))
	}
	raw, _ := json.Marshal(rows[0].(map[string]any)["data"])
	var data map[string]any
	_ = json.Unmarshal(raw, &data)
	meal, _ := cols["Bữa ăn"]["config"].(map[string]any)["options"].([]any)
	if data[cols["Số người"]["id"].(string)] != 4.0 || data[cols["Bữa ăn"]["id"].(string)] != meal[1].(map[string]any)["id"] {
		t.Fatalf("record data %v", data)
	}
	if r := pollRun(t, alice, auto); r["status"] != "success" {
		t.Fatalf("form.submitted automation run: %v", r)
	}
}

// Dry run shows what would happen and leaves no run behind.
func TestIntegrationAutomationDryRun(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, _, _, _, _ := seedWorkspace(t, srv, spy)
	auto := dataMap(want(t, alice, 201, "POST", "/automations", map[string]any{"name": "Đơn duyệt",
		"trigger_type": "event", "trigger_config": map[string]any{"event_type": "approval.approved"}}))["id"].(string)
	res := dataMap(want(t, alice, 200, "POST", "/automations/"+auto+"/dry-run", map[string]any{
		"data": map[string]any{"applicant_name": "Lan"},
		"steps": []any{
			map[string]any{"kind": "condition", "config": map[string]any{"field": "event.applicant_name", "op": "exists"}},
			map[string]any{"kind": "action", "config": map[string]any{"type": "send_email", "to": "x@y.z", "subject": "{{event.applicant_name}} nghỉ"}},
		},
	}))
	steps := res["steps"].([]any)
	if res["status"] != "success" || len(steps) != 2 || !strings.Contains(steps[1].(map[string]any)["detail"].(string), "Lan nghỉ") {
		t.Fatalf("dry run %v", res)
	}
	if runs := dataList(want(t, alice, 200, "GET", "/automations/"+auto+"/runs", nil)); len(runs) != 0 {
		t.Fatalf("dry run left %d runs", len(runs))
	}
}

// One person edits a slide at a time; others see who and cannot overwrite it.
func TestIntegrationSlideSoftLock(t *testing.T) {
	srv, spy, pool := setup(t)
	alice, bob, _, _, _ := seedWorkspace(t, srv, spy)
	deck := dataMap(want(t, alice, 201, "POST", "/slides/decks", map[string]any{"title": "Kế hoạch"}))["id"].(string)
	slide := dataMap(want(t, alice, 201, "POST", "/slides/decks/"+deck+"/slides", map[string]any{"title": "Mở đầu"}))["id"].(string)

	if e := dataMap(want(t, alice, 200, "POST", "/slides/slides/"+slide+"/editing", nil)); e["mine"] != true {
		t.Fatalf("alice claim %v", e)
	}
	e := dataMap(want(t, bob, 200, "POST", "/slides/slides/"+slide+"/editing", nil))
	if e["mine"] != false || e["editing_name"] == "" {
		t.Fatalf("bob should see alice editing: %v", e)
	}
	want(t, bob, 409, "PATCH", "/slides/slides/"+slide, map[string]any{"title": "Đè"})
	want(t, alice, 200, "PATCH", "/slides/slides/"+slide, map[string]any{"title": "Mở đầu mới"})

	want(t, alice, 204, "DELETE", "/slides/slides/"+slide+"/editing", nil)
	if e := dataMap(want(t, bob, 200, "POST", "/slides/slides/"+slide+"/editing", nil)); e["mine"] != true {
		t.Fatalf("released slide should go to bob: %v", e)
	}
	// A claim nobody renews lapses on its own.
	if _, err := pool.Exec(context.Background(), `UPDATE slides SET editing_until = now() - interval '1 second' WHERE id = $1`, slide); err != nil {
		t.Fatal(err)
	}
	want(t, alice, 200, "PATCH", "/slides/slides/"+slide, map[string]any{"title": "Sau khi hết hạn"})
}
