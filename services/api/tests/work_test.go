package tests

import (
	"testing"
)

func hasID(list []any, id string) bool {
	for _, raw := range list {
		if raw.(map[string]any)["id"] == id {
			return true
		}
	}
	return false
}

func notesOf(t *testing.T, c *client, typ string) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, raw := range dataList(want(t, c, 200, "GET", "/notifications", nil)) {
		if n := raw.(map[string]any); n["type"] == typ {
			out = append(out, n)
		}
	}
	return out
}

// Projects are seen only by their people; assigning work brings the assignee in and tells them.
func TestIntegrationMeegleMembersAndMyTasks(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, bob, wsID, _, bobID := seedWorkspace(t, srv, spy)
	dan, _ := join(t, srv, spy, alice, wsID, "dan@chat.io", "MEMBER")

	prj := dataMap(want(t, dan, 201, "POST", "/meegle/projects", map[string]any{"name": "Kín", "key": "KIN"}))["id"].(string)
	task := dataMap(want(t, dan, 201, "POST", "/meegle/projects/"+prj+"/tasks", map[string]any{"title": "Việc kín"}))["id"].(string)

	// Not a member: nothing to see or write.
	if hasID(dataList(want(t, bob, 200, "GET", "/meegle/projects", nil)), prj) {
		t.Fatal("a non-member must not see the project in the list")
	}
	for _, s := range []struct {
		method, path string
		in           any
	}{
		{"GET", "/meegle/projects/" + prj, nil},
		{"GET", "/meegle/projects/" + prj + "/tasks", nil},
		{"GET", "/meegle/projects/" + prj + "/sprints", nil},
		{"GET", "/meegle/projects/" + prj + "/members", nil},
		{"POST", "/meegle/projects/" + prj + "/tasks", map[string]any{"title": "x"}},
		{"POST", "/meegle/projects/" + prj + "/sprints", map[string]any{"name": "x"}},
		{"POST", "/meegle/projects/" + prj + "/members", map[string]any{"user_id": bobID}},
		{"GET", "/meegle/tasks/" + task, nil},
		{"PATCH", "/meegle/tasks/" + task, map[string]any{"title": "x"}},
		{"PATCH", "/meegle/tasks/" + task + "/move", map[string]any{"status": "done"}},
		{"GET", "/meegle/tasks/" + task + "/comments", nil},
		{"POST", "/meegle/tasks/" + task + "/comments", map[string]any{"comment": "x"}},
	} {
		want(t, bob, 403, s.method, s.path, s.in)
	}
	// Workspace admins see every project.
	if !hasID(dataList(want(t, alice, 200, "GET", "/meegle/projects", nil)), prj) {
		t.Fatal("an admin must see every project")
	}

	// Assigning bob makes him a member and tells him, with a link to the task.
	mine := dataMap(want(t, dan, 201, "POST", "/meegle/projects/"+prj+"/tasks",
		map[string]any{"title": "Viết báo cáo", "assignee_id": bobID, "due_date": "2030-01-10"}))
	mineID := mine["id"].(string)
	if mine["assignee_name"] != "Bob" {
		t.Errorf("assignee name = %v, want the user's name", mine["assignee_name"])
	}
	want(t, bob, 200, "GET", "/meegle/projects/"+prj+"/tasks", nil)
	notes := notesOf(t, bob, "meegle.assigned")
	if len(notes) != 1 || notes[0]["data"].(map[string]any)["link"] != "/meegle?task="+mineID {
		t.Fatalf("assignment note = %#v", notes)
	}
	my := dataList(want(t, bob, 200, "GET", "/meegle/my-tasks", nil))
	if len(my) != 1 || my[0].(map[string]any)["project_name"] != "Kín" {
		t.Fatalf("my tasks = %#v", my)
	}

	// Saving other fields keeps the assignee; moving the due date tells him again.
	want(t, dan, 200, "PATCH", "/meegle/tasks/"+mineID, map[string]any{"title": "Viết báo cáo quý"})
	if got := dataMap(want(t, bob, 200, "GET", "/meegle/tasks/"+mineID, nil)); got["assignee_id"] != bobID {
		t.Fatalf("a patch without assignee_id cleared it: %#v", got["assignee_id"])
	}
	if n := len(notesOf(t, bob, "meegle.due_changed")); n != 0 {
		t.Fatalf("no due change yet, got %d notes", n)
	}
	want(t, dan, 200, "PATCH", "/meegle/tasks/"+mineID, map[string]any{"due_date": "2030-01-12"})
	if n := len(notesOf(t, bob, "meegle.due_changed")); n != 1 {
		t.Fatalf("due change notes = %d, want 1", n)
	}
	// His own change does not notify him.
	want(t, bob, 200, "PATCH", "/meegle/tasks/"+mineID, map[string]any{"due_date": "2030-01-15"})
	if n := len(notesOf(t, bob, "meegle.due_changed")); n != 1 {
		t.Fatalf("self change notified: %d", n)
	}
	// Done work leaves "my tasks".
	want(t, bob, 200, "PATCH", "/meegle/tasks/"+mineID+"/move", map[string]any{"status": "done"})
	if n := len(dataList(want(t, bob, 200, "GET", "/meegle/my-tasks", nil))); n != 0 {
		t.Fatalf("done task still listed: %d", n)
	}

	// Only the owner manages members; removing bob shuts him out again.
	want(t, bob, 403, "DELETE", "/meegle/projects/"+prj+"/members/"+bobID, nil)
	want(t, dan, 204, "DELETE", "/meegle/projects/"+prj+"/members/"+bobID, nil)
	want(t, bob, 403, "GET", "/meegle/tasks/"+mineID, nil)
	want(t, dan, 204, "POST", "/meegle/projects/"+prj+"/members", map[string]any{"user_id": bobID})
	want(t, bob, 200, "GET", "/meegle/tasks/"+mineID, nil)
}

// A task splits into sub-tasks one level deep, and shows their progress.
func TestIntegrationMeegleSubtasks(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, _, _, _, _ := seedWorkspace(t, srv, spy)
	prj := dataMap(want(t, alice, 201, "POST", "/meegle/projects", map[string]any{"name": "P", "key": "P"}))["id"].(string)
	other := dataMap(want(t, alice, 201, "POST", "/meegle/projects", map[string]any{"name": "Q", "key": "Q"}))["id"].(string)
	parent := dataMap(want(t, alice, 201, "POST", "/meegle/projects/"+prj+"/tasks", map[string]any{"title": "Cha"}))["id"].(string)
	sub := func(title string) string {
		return dataMap(want(t, alice, 201, "POST", "/meegle/projects/"+prj+"/tasks",
			map[string]any{"title": title, "parent_task_id": parent}))["id"].(string)
	}
	a, _ := sub("Con 1"), sub("Con 2")
	want(t, alice, 200, "PATCH", "/meegle/tasks/"+a+"/move", map[string]any{"status": "done"})

	p := dataMap(want(t, alice, 200, "GET", "/meegle/tasks/"+parent, nil))
	if p["subtask_count"] != float64(2) || p["subtask_done"] != float64(1) {
		t.Fatalf("progress = %v/%v, want 1/2", p["subtask_done"], p["subtask_count"])
	}
	if n := len(dataList(want(t, alice, 200, "GET", "/meegle/projects/"+prj+"/tasks?parent_id="+parent, nil))); n != 2 {
		t.Fatalf("sub-task list = %d", n)
	}
	if n := len(dataList(want(t, alice, 200, "GET", "/meegle/projects/"+prj+"/tasks?parent_id=none", nil))); n != 1 {
		t.Fatalf("top-level list = %d", n)
	}
	want(t, alice, 422, "POST", "/meegle/projects/"+prj+"/tasks", map[string]any{"title": "Cháu", "parent_task_id": a})
	want(t, alice, 422, "POST", "/meegle/projects/"+other+"/tasks", map[string]any{"title": "Lạc", "parent_task_id": parent})

	// Deleting the parent takes its sub-tasks.
	want(t, alice, 204, "DELETE", "/meegle/tasks/"+parent, nil)
	want(t, alice, 404, "GET", "/meegle/tasks/"+a, nil)
}

// Base cells keep their type: numbers, dates, emails and select options are checked on write.
func TestIntegrationBaseFieldValidation(t *testing.T) {
	srv, spy, _ := setup(t)
	a, _, _, _, _ := seedWorkspace(t, srv, spy)
	baseID := dataMap(want(t, a, 201, "POST", "/bases", map[string]any{"name": "CRM"}))["id"].(string)
	td := dataMap(want(t, a, 201, "POST", "/bases/"+baseID+"/tables", map[string]any{"name": "Leads"}))
	tableID := td["table"].(map[string]any)["id"].(string)
	field := func(name, typ string, cfg any) string {
		in := map[string]any{"name": name, "type": typ}
		if cfg != nil {
			in["config"] = cfg
		}
		return dataMap(want(t, a, 201, "POST", "/tables/"+tableID+"/fields", in))["id"].(string)
	}
	opts := map[string]any{"options": []any{map[string]any{"id": "o1", "name": "Mới"}, map[string]any{"id": "o2", "name": "Chốt"}}}
	num, day, mail := field("Điểm", "NUMBER", nil), field("Ngày", "DATE", nil), field("Email", "EMAIL", nil)
	one, many := field("Giai đoạn", "SINGLE_SELECT", opts), field("Nhãn", "MULTI_SELECT", opts)

	rec := func(code int, data map[string]any) map[string]any {
		t.Helper()
		return want(t, a, code, "POST", "/tables/"+tableID+"/records", map[string]any{"data": data})
	}
	for _, bad := range []map[string]any{
		{num: "mười"}, {num: true}, {day: "32/13/2030"}, {mail: "khong-phai-email"},
		{one: "o9"}, {many: []any{"o1", "o9"}}, {many: "o1"},
	} {
		rec(422, bad)
	}
	// Good values, a number as text and an option by name are stored in their typed form.
	got := dataMap(rec(201, map[string]any{num: "12.5", day: "2030-01-02", mail: "an@lac.vn", one: "Chốt", many: []any{"o1"}}))
	data := got["data"].(map[string]any)
	if data[num] != 12.5 || data[one] != "o2" {
		t.Fatalf("stored %#v", data)
	}
	recID := got["id"].(string)
	want(t, a, 422, "PATCH", "/records/"+recID, map[string]any{"data": map[string]any{num: "abc"}})
	want(t, a, 200, "PATCH", "/records/"+recID, map[string]any{"data": map[string]any{num: nil, one: nil}})
}
