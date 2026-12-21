package tests

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// The home page is built from the modules' own scoped reads: an employee gets no team blocks,
// a head gets only their people, an approver sees what waits for them, and a colleague learns
// who is away but never why.
func TestIntegrationHomeByRole(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, _, ws, _, _ := seedWorkspace(t, srv, spy)
	head, headID := addMember(t, srv, spy, alice, "head@home.io", "Head")
	emp, empID := addMember(t, srv, spy, alice, "emp@home.io", "Emp")
	other, _ := addMember(t, srv, spy, alice, "other@home.io", "Other")

	dept := dataMap(want(t, alice, 201, "POST", "/workspaces/"+ws+"/departments", map[string]any{"name": "Kho"}))["id"].(string)
	for _, u := range []string{headID, empID} {
		want(t, alice, 204, "POST", "/workspaces/"+ws+"/departments/"+dept+"/members", map[string]any{"user_id": u})
	}
	want(t, alice, 204, "PUT", "/workspaces/"+ws+"/departments/"+dept+"/members/"+headID+"/role", map[string]any{"role": "HEAD"})

	home := func(c *client) map[string]any { return dataMap(want(t, c, 200, "GET", "/home", nil)) }
	block := func(h map[string]any, k string) map[string]any { m, _ := h[k].(map[string]any); return m }

	h := home(emp)
	if h["attendance_review"] != nil || h["exceptions"] != nil || h["approvals"] != nil && block(h, "approvals")["count"] != float64(0) {
		t.Fatalf("an employee got team blocks: %#v", h)
	}
	if h["role"].(map[string]any)["head"] != false {
		t.Fatalf("emp role %#v", h["role"])
	}
	if hh := home(head); hh["role"].(map[string]any)["head"] != true || block(hh, "exceptions")["scope"] != "team" {
		t.Fatalf("head view %#v", hh)
	}
	if ha := home(alice); block(ha, "exceptions")["scope"] != "all" {
		t.Fatalf("admin exceptions %#v", ha["exceptions"])
	}

	// Emp asks for leave tomorrow. Head (the approver) sees it waiting; Emp sees it as theirs.
	tomorrow := time.Now().AddDate(0, 0, 1).Format("2006-01-02")
	def := dataMap(want(t, alice, 201, "POST", "/approval/definitions", map[string]any{"name": "Nghỉ", "group_name": "Nhân sự", "kind": "leave", "approver_type": "manager"}))["id"]
	req := dataMap(want(t, emp, 201, "POST", "/approval/requests", map[string]any{"definition_id": def, "title": "Nghỉ việc nhà",
		"form_data": map[string]any{"start_date": tomorrow, "end_date": tomorrow, "reason": "Bí mật gia đình"}}))["id"].(string)
	if n := block(home(head), "approvals")["count"]; n != float64(1) {
		t.Fatalf("approver sees %v waiting, want 1", n)
	}
	if n := block(home(emp), "requests")["count"]; n != float64(1) {
		t.Fatalf("applicant sees %v pending, want 1", n)
	}
	if n := block(home(other), "approvals"); n != nil && n["count"] != float64(0) {
		t.Fatalf("a bystander sees approvals: %#v", n)
	}

	want(t, head, 200, "POST", "/approval/requests/"+req+"/action", map[string]any{"action": "approve"})
	for _, who := range []struct {
		c      *client
		inTeam bool
	}{{head, true}, {other, false}} {
		h := home(who.c)
		away, _ := h["away"].([]any)
		if len(away) != 1 {
			t.Fatalf("away list %#v", h["away"])
		}
		a := away[0].(map[string]any)
		if a["name"] != "Emp" || a["from"] != tomorrow || a["in_team"] != who.inTeam {
			t.Fatalf("away entry %#v", a)
		}
	}
	raw, _ := json.Marshal(want(t, other, 200, "GET", "/home", nil))
	if strings.Contains(strings.ToLower(string(raw)), "bí mật") {
		t.Fatal("a colleague saw the leave reason on the home page")
	}
}
