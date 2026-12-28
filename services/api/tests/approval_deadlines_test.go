package tests

import (
	"context"
	"testing"
	"time"

	"github.com/lark-platform/api/internal/approval"
)

// A step past its deadline is reminded once and then escalated; a decided request feeds the
// processing-time report; approved leave can be taken back or moved, and the sheet follows.
func TestIntegrationApprovalDeadlinesAndLeaveChanges(t *testing.T) {
	srv, spy, pool := setup(t)
	alice, _, ws, _, _ := seedWorkspace(t, srv, spy)
	head, headID := addMember(t, srv, spy, alice, "head@sla.io", "Head")
	emp, empID := addMember(t, srv, spy, alice, "emp@sla.io", "Emp")
	outsider, _ := addMember(t, srv, spy, alice, "out@sla.io", "Out")
	dept := dataMap(want(t, alice, 201, "POST", "/workspaces/"+ws+"/departments", map[string]any{"name": "Kho"}))["id"].(string)
	for _, u := range []string{headID, empID} {
		want(t, alice, 204, "POST", "/workspaces/"+ws+"/departments/"+dept+"/members", map[string]any{"user_id": u})
	}
	want(t, alice, 204, "PUT", "/workspaces/"+ws+"/departments/"+dept+"/members/"+headID+"/role", map[string]any{"role": "HEAD"})

	def := dataMap(want(t, alice, 201, "POST", "/approval/definitions", map[string]any{"name": "Nghỉ", "group_name": "Nhân sự",
		"kind": "leave", "approver_type": "manager", "sla_hours": 1}))["id"]
	day := func(n int) string { return time.Now().AddDate(0, 0, n).Format("2006-01-02") }
	send := func(c *client, n int) string {
		return dataMap(want(t, c, 201, "POST", "/approval/requests", map[string]any{"definition_id": def, "title": "Nghỉ",
			"form_data": map[string]any{"start_date": day(n), "end_date": day(n), "reason": "x"}}))["id"].(string)
	}

	req := send(emp, 3)
	got := dataMap(want(t, emp, 200, "GET", "/approval/requests/"+req, nil))
	if got["due_at"] == nil || got["overdue"] != false {
		t.Fatalf("new request: due_at %v overdue %v", got["due_at"], got["overdue"])
	}

	// Past its deadline: reminded once, and shown as overdue on the approver's home.
	ctx := context.Background()
	svc := approval.New(approval.Deps{DB: pool})
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE approval_requests SET due_at = now() - interval '30 minutes' WHERE id = $1`, req)
	svc.SLAOnce(ctx, time.Now())
	svc.SLAOnce(ctx, time.Now()) // the second pass must not remind again
	var reminded int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM approval_timeline WHERE request_id = $1 AND action = 'remind'`, req).Scan(&reminded); err != nil || reminded != 1 {
		t.Fatalf("reminders %d (%v), want 1", reminded, err)
	}
	if h := dataMap(want(t, head, 200, "GET", "/home", nil))["approvals"].(map[string]any); h["overdue"] != float64(1) {
		t.Fatalf("head home approvals %#v", h)
	}
	if n := len(dataList(want(t, alice, 200, "GET", "/approval/requests?tab=pending", nil))); n != 0 {
		t.Fatalf("admin already sees %d before escalation", n)
	}

	// Unanswered for as long again: the head's leaders (here the admins) may decide.
	exec(`UPDATE approval_requests SET due_at = now() - interval '3 hours' WHERE id = $1`, req)
	svc.SLAOnce(ctx, time.Now())
	if n := len(dataList(want(t, alice, 200, "GET", "/approval/requests?tab=pending", nil))); n != 1 {
		t.Fatalf("admin sees %d after escalation, want 1", n)
	}
	want(t, alice, 200, "POST", "/approval/requests/"+req+"/action", map[string]any{"action": "approve"})
	away := func(c *client, n int) int {
		return len(dataList(want(t, c, 200, "GET", "/attendance/away?from="+day(n)+"&to="+day(n), nil)))
	}
	if away(outsider, 3) != 1 {
		t.Fatal("approved leave is not on the away list")
	}

	// The processing-time report: admins see all, heads their people, others nothing.
	rows := dataList(want(t, alice, 200, "GET", "/approval/report", nil))
	if len(rows) != 1 || rows[0].(map[string]any)["approved"] != float64(1) || rows[0].(map[string]any)["escalated"] != float64(1) {
		t.Fatalf("report %#v", rows)
	}
	if n := len(dataList(want(t, head, 200, "GET", "/approval/report", nil))); n != 1 {
		t.Fatalf("head report rows %d, want 1", n)
	}
	want(t, emp, 403, "GET", "/approval/report", nil)

	// Taking approved leave back removes it from the away list straight away; only someone with a stake in it may even see it.
	want(t, outsider, 404, "POST", "/approval/requests/"+req+"/action", map[string]any{"action": "cancel"})
	want(t, emp, 200, "POST", "/approval/requests/"+req+"/action", map[string]any{"action": "cancel"})
	if away(outsider, 3) != 0 {
		t.Fatal("cancelled leave still on the away list")
	}

	// Moving approved leave: a new request needs approval again, the old one stops counting.
	old := send(emp, 5)
	want(t, head, 200, "POST", "/approval/requests/"+old+"/action", map[string]any{"action": "approve"})
	if away(outsider, 5) != 1 {
		t.Fatal("second leave not away")
	}
	moved := dataMap(want(t, emp, 201, "POST", "/approval/requests/"+old+"/change", map[string]any{"start_date": day(6), "end_date": day(7)}))
	if moved["status"] != "pending" {
		t.Fatalf("moved leave is %v, want pending", moved["status"])
	}
	if st := dataMap(want(t, emp, 200, "GET", "/approval/requests/"+old, nil))["status"]; st != "cancelled" || away(outsider, 5) != 0 {
		t.Fatalf("old leave %v / away %d", st, away(outsider, 5))
	}
	want(t, outsider, 404, "POST", "/approval/requests/"+old+"/change", map[string]any{"start_date": day(6), "end_date": day(6)})

	// Attendance by department: HR and admins see everyone, a head their own, a member none.
	month := time.Now().Format("2006-01")
	var found bool
	for _, d := range dataList(want(t, alice, 200, "GET", "/attendance/report/departments?month="+month, nil)) {
		if d.(map[string]any)["name"] == "Kho" && len(d.(map[string]any)["people"].([]any)) == 2 {
			found = true
		}
	}
	if !found {
		t.Fatal("department Kho with two people missing from the report")
	}
	if rows := dataList(want(t, head, 200, "GET", "/attendance/report/departments?month="+month, nil)); len(rows) != 1 {
		t.Fatalf("head sees %d departments, want 1", len(rows))
	}
	want(t, emp, 403, "GET", "/attendance/report/departments?month="+month, nil)
}
