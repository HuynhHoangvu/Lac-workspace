package tests

import (
	"testing"
	"time"
)

// A request goes to the sender's nearest head, then to the extra steps whose condition holds;
// a deputy standing in decides while the head is away; heads see their own people only.
func TestIntegrationOrgRolesAndApprovalSteps(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, bob, ws, _, bobID := seedWorkspace(t, srv, spy) // alice OWNER, bob MEMBER
	head, headID := addMember(t, srv, spy, alice, "head@chat.io", "Head")
	emp, empID := addMember(t, srv, spy, alice, "emp@chat.io", "Emp")
	sub, subID := addMember(t, srv, spy, alice, "sub@chat.io", "Sub")

	mk := func(name string, parent any) string {
		resp, body := alice.do("POST", "/workspaces/"+ws+"/departments", map[string]any{"name": name, "parent_id": parent})
		if resp.StatusCode != 201 {
			t.Fatalf("department %s: %d %#v", name, resp.StatusCode, body)
		}
		return dataMap(body)["id"].(string)
	}
	put := func(dept, uid string) {
		if resp, _ := alice.do("POST", "/workspaces/"+ws+"/departments/"+dept+"/members", map[string]any{"user_id": uid}); resp.StatusCode != 204 {
			t.Fatalf("assign: %d", resp.StatusCode)
		}
	}
	sales := mk("Kinh doanh", nil)
	north := mk("Miền Bắc", sales) // no head of its own: requests climb to Kinh doanh
	put(sales, headID)
	put(north, empID)
	if resp, _ := emp.do("PUT", "/workspaces/"+ws+"/departments/"+sales+"/members/"+headID+"/role", map[string]any{"role": "HEAD"}); resp.StatusCode != 403 {
		t.Fatalf("a member made someone head: %d", resp.StatusCode)
	}
	if resp, _ := alice.do("PUT", "/workspaces/"+ws+"/departments/"+sales+"/members/"+headID+"/role", map[string]any{"role": "HEAD"}); resp.StatusCode != 204 {
		t.Fatalf("set head: %d", resp.StatusCode)
	}
	_, mine := head.do("GET", "/workspaces", nil)
	if leads := dataList(mine)[0].(map[string]any)["leads"].([]any); len(leads) != 1 || leads[0] != sales {
		t.Fatalf("head leads %v", leads)
	}

	submit := func(c *client, def string, form map[string]any) map[string]any {
		resp, body := c.do("POST", "/approval/requests", map[string]any{"definition_id": def, "title": "Đơn", "form_data": form})
		if resp.StatusCode != 201 {
			t.Fatalf("submit: %d %#v", resp.StatusCode, body)
		}
		return dataMap(body)
	}
	act := func(c *client, id, action string) map[string]any {
		resp, body := c.do("POST", "/approval/requests/"+id+"/action", map[string]any{"action": action})
		if resp.StatusCode != 200 {
			t.Fatalf("%s: %d %#v", action, resp.StatusCode, body)
		}
		return dataMap(body)
	}
	waiting := func(c *client) int {
		_, body := c.do("GET", "/approval/requests?tab=to_review", nil) // the tab the web sends
		return len(dataList(body))
	}

	// The built-in leave form goes to the head, not to the admins.
	_, defs := emp.do("GET", "/approval/definitions", nil)
	var leave string
	for _, d := range dataList(defs) {
		if d.(map[string]any)["kind"] == "leave" {
			leave = d.(map[string]any)["id"].(string)
		}
	}
	if leave == "" {
		t.Fatal("no leave template")
	}
	if resp, _ := emp.do("POST", "/approval/requests", map[string]any{"definition_id": leave, "title": "x",
		"form_data": map[string]any{"leave_type": "Nghỉ phép năm", "start_date": "2026-05-04", "end_date": "2026-05-01", "reason": "x"}}); resp.StatusCode != 422 && resp.StatusCode != 400 {
		t.Fatalf("leave ending before it starts: %d", resp.StatusCode)
	}
	r := submit(emp, leave, map[string]any{"leave_type": "Nghỉ phép năm", "start_date": "2026-05-04", "end_date": "2026-05-05", "reason": "Về quê"})
	if steps := r["step_approvers"].([]any); len(steps) != 1 || steps[0].([]any)[0] != headID {
		t.Fatalf("leave went to %v, want the head", steps)
	}
	if waiting(head) != 1 || waiting(alice) != 0 {
		t.Fatalf("waiting: head %d, admin %d", waiting(head), waiting(alice))
	}
	if resp, _ := bob.do("GET", "/approval/requests/"+r["id"].(string), nil); resp.StatusCode != 404 {
		t.Fatalf("bystander reads the leave request: %d", resp.StatusCode)
	}
	if act(head, r["id"].(string), "approve")["status"] != "approved" {
		t.Fatal("head approval did not finish the request")
	}

	// Two levels: the head, then Bob only from 10 million.
	resp, body := alice.do("POST", "/approval/definitions", map[string]any{
		"name": "Chi tiền", "group_name": "Tài chính",
		"form_schema": []map[string]any{{"id": "amount", "label": "Số tiền", "type": "number", "required": true}},
		"steps":       []map[string]any{{"type": "manager"}, {"type": "users", "user_ids": []string{bobID}, "when": map[string]any{"field": "amount", "min": 10000000}}},
	})
	if resp.StatusCode != 201 {
		t.Fatalf("definition: %d %#v", resp.StatusCode, body)
	}
	pay := dataMap(body)["id"].(string)
	if small := submit(emp, pay, map[string]any{"amount": "5000000"}); len(small["step_approvers"].([]any)) != 1 {
		t.Fatalf("small amount steps %v", small["step_approvers"])
	}
	big := submit(emp, pay, map[string]any{"amount": 20000000})
	id := big["id"].(string)
	if len(big["step_approvers"].([]any)) != 2 || waiting(bob) != 0 {
		t.Fatalf("big amount: steps %v, bob waiting %d before the head", big["step_approvers"], waiting(bob))
	}
	if resp, _ := bob.do("POST", "/approval/requests/"+id+"/action", map[string]any{"action": "approve"}); resp.StatusCode != 403 {
		t.Fatalf("step 2 approved before step 1: %d", resp.StatusCode)
	}
	if got := act(head, id, "approve"); got["status"] != "pending" || got["current_step"].(float64) != 2 {
		t.Fatalf("after step 1: %v step %v", got["status"], got["current_step"])
	}
	if act(bob, id, "approve")["status"] != "approved" {
		t.Fatal("step 2 did not finish the request")
	}

	// The head is away: Sub stands in today.
	vn, _ := time.LoadLocation("Asia/Ho_Chi_Minh")
	today := time.Now().In(vn).Format("2006-01-02")
	if resp, body := head.do("POST", "/approval/delegations", map[string]any{"delegate_id": subID, "from_date": today, "to_date": today}); resp.StatusCode != 201 {
		t.Fatalf("delegate: %d %#v", resp.StatusCode, body)
	}
	away := submit(emp, pay, map[string]any{"amount": 1})
	if waiting(sub) != 2 || act(sub, away["id"].(string), "approve")["status"] != "approved" {
		t.Fatal("stand-in could not decide")
	}

	// Attendance review: the head sees his people, a plain member sees nothing, HR sees all.
	if resp, _ := head.do("GET", "/attendance/pending", nil); resp.StatusCode != 200 {
		t.Fatalf("head pending: %d", resp.StatusCode)
	}
	if resp, _ := bob.do("GET", "/attendance/pending", nil); resp.StatusCode != 403 {
		t.Fatalf("member pending: %d", resp.StatusCode)
	}
	if resp, _ := head.do("GET", "/attendance/records?user_id="+empID+"&month=2026-05", nil); resp.StatusCode == 403 {
		t.Fatal("head cannot read his employee's attendance")
	}
	if resp, _ := alice.do("PUT", "/workspaces/"+ws+"/members/"+bobID+"/hr", map[string]any{"is_hr": true}); resp.StatusCode != 204 {
		t.Fatalf("set HR: %d", resp.StatusCode)
	}
	if resp, _ := bob.do("GET", "/attendance/admin/summary?month=2026-05", nil); resp.StatusCode != 200 {
		t.Fatalf("HR summary: %d", resp.StatusCode)
	}

	// Custom routing: a fixed department's head, the head one level up, all must agree,
	// and a step only for senders of one department.
	tpl := func(steps []map[string]any) string {
		resp, body := alice.do("POST", "/approval/definitions", map[string]any{"name": "T", "group_name": "G", "steps": steps})
		if resp.StatusCode != 201 {
			t.Fatalf("template: %d %#v", resp.StatusCode, body)
		}
		return dataMap(body)["id"].(string)
	}
	steps := func(r map[string]any) []any { return r["step_approvers"].([]any) }
	if got := steps(submit(bob, tpl([]map[string]any{{"type": "dept_head", "dept_id": sales}}), map[string]any{})); got[0].([]any)[0] != headID {
		t.Fatalf("fixed department head: %v", got)
	}
	if resp, _ := alice.do("PUT", "/workspaces/"+ws+"/departments/"+north+"/members/"+empID+"/role", map[string]any{"role": "MEMBER"}); resp.StatusCode != 204 {
		t.Fatal("role reset")
	}
	put(north, subID)
	alice.do("PUT", "/workspaces/"+ws+"/departments/"+north+"/members/"+subID+"/role", map[string]any{"role": "HEAD"})
	two := steps(submit(emp, tpl([]map[string]any{{"type": "manager"}, {"type": "manager", "level": 2}}), map[string]any{}))
	if len(two) != 2 || two[0].([]any)[0] != subID || two[1].([]any)[0] != headID {
		t.Fatalf("level 1 then 2: %v", two)
	}
	all := submit(emp, tpl([]map[string]any{{"type": "users", "user_ids": []string{bobID, headID}, "mode": "all"}}), map[string]any{})
	aid := all["id"].(string)
	if act(bob, aid, "approve")["status"] != "pending" {
		t.Fatal("one of two finished an all-must-agree step")
	}
	if resp, _ := bob.do("POST", "/approval/requests/"+aid+"/action", map[string]any{"action": "approve"}); resp.StatusCode != 403 {
		t.Fatalf("same person agreed twice: %d", resp.StatusCode)
	}
	if act(head, aid, "approve")["status"] != "approved" {
		t.Fatal("both agreed but the request is still open")
	}
	only := tpl([]map[string]any{{"type": "admin"}, {"type": "users", "user_ids": []string{bobID}, "when": map[string]any{"dept_ids": []string{north}}}})
	if n := len(steps(submit(emp, only, map[string]any{}))); n != 2 {
		t.Fatalf("sender in Miền Bắc: %d steps, want 2", n)
	}
	if n := len(steps(submit(head, only, map[string]any{}))); n != 1 {
		t.Fatalf("sender outside Miền Bắc: %d steps, want 1", n)
	}
}
