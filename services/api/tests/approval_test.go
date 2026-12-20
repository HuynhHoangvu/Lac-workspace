package tests

import (
	"net/http/httptest"
	"sync"
	"testing"
)

// addMember invites email into owner's workspace and returns that member's logged-in client.
func addMember(t *testing.T, srv *httptest.Server, spy *mailSpy, owner *client, email, name string) (*client, string) {
	t.Helper()
	c := newClient(t, srv.URL)
	registerAndLogin(t, c, email, name)
	if resp, _ := owner.do("POST", "/workspaces/"+owner.ws+"/invitations", map[string]any{"email": email, "role": "MEMBER"}); resp.StatusCode != 201 {
		t.Fatalf("invite %s: %d", email, resp.StatusCode)
	}
	token := tokenRe.FindStringSubmatch(spy.last.Body)[1]
	if resp, _ := c.do("POST", "/invitations/"+token+"/accept", nil); resp.StatusCode != 200 {
		t.Fatalf("accept %s: %d", email, resp.StatusCode)
	}
	c.ws = owner.ws
	_, list := owner.do("GET", "/workspaces/"+owner.ws+"/members", nil)
	for _, raw := range list["data"].([]any) {
		if m := raw.(map[string]any); m["email"] == email {
			return c, m["user_id"].(string)
		}
	}
	t.Fatalf("member %s not found", email)
	return nil, ""
}

func TestIntegrationApprovalControls(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, bob, _, _, bobID := seedWorkspace(t, srv, spy) // alice OWNER, bob MEMBER (the approver)
	carol, _ := addMember(t, srv, spy, alice, "carol@chat.io", "Carol")
	dave, _ := addMember(t, srv, spy, alice, "dave@chat.io", "Dave")

	resp, body := alice.do("POST", "/approval/definitions", map[string]any{
		"name": "Chi phí", "group_name": "Tài chính", "approver_type": "specific_users", "approver_ids": []string{bobID},
	})
	if resp.StatusCode != 200 && resp.StatusCode != 201 {
		t.Fatalf("definition: %d %#v", resp.StatusCode, body)
	}
	def := dataMap(body)["id"].(string)
	submit := func(c *client) string {
		resp, body := c.do("POST", "/approval/requests", map[string]any{"definition_id": def, "title": "Đơn", "form_data": map[string]any{"amount": 5000000}})
		if resp.StatusCode != 200 && resp.StatusCode != 201 {
			t.Fatalf("submit: %d %#v", resp.StatusCode, body)
		}
		return dataMap(body)["id"].(string)
	}
	act := func(c *client, id, action string) int {
		resp, _ := c.do("POST", "/approval/requests/"+id+"/action", map[string]any{"action": action})
		return resp.StatusCode
	}

	r1 := submit(carol)

	// A bystander must not read, comment on, or decide someone else's request.
	if resp, _ := dave.do("GET", "/approval/requests/"+r1, nil); resp.StatusCode != 404 {
		t.Fatalf("bystander read: %d, want 404", resp.StatusCode)
	}
	if st := act(dave, r1, "comment"); st != 404 {
		t.Fatalf("bystander comment: %d, want 404", st)
	}
	if st := act(dave, r1, "approve"); st != 404 && st != 403 {
		t.Fatalf("bystander approve: %d", st)
	}
	// The applicant, the approver and an admin can all see it.
	for name, c := range map[string]*client{"carol": carol, "bob": bob, "alice": alice} {
		if resp, _ := c.do("GET", "/approval/requests/"+r1, nil); resp.StatusCode != 200 {
			t.Fatalf("%s cannot read the request: %d", name, resp.StatusCode)
		}
	}

	// Nobody approves their own request, not even an admin.
	own := submit(alice)
	if st := act(alice, own, "approve"); st != 403 {
		t.Fatalf("admin self-approve: %d, want 403", st)
	}

	// A decided request is final.
	if st := act(bob, r1, "approve"); st != 200 {
		t.Fatalf("approve: %d", st)
	}
	if st := act(bob, r1, "reject"); st != 409 {
		t.Fatalf("reject after approve: %d, want 409", st)
	}
	if st := act(carol, r1, "cancel"); st != 409 {
		t.Fatalf("cancel after approve: %d, want 409", st)
	}

	// Approve and cancel racing on the same request: exactly one wins, status matches the winner.
	for i := 0; i < 6; i++ {
		id := submit(carol)
		var wg sync.WaitGroup
		codes := make([]int, 2)
		wg.Add(2)
		go func() { defer wg.Done(); codes[0] = act(bob, id, "approve") }()
		go func() { defer wg.Done(); codes[1] = act(carol, id, "cancel") }()
		wg.Wait()
		wins := 0
		for _, c := range codes {
			if c == 200 {
				wins++
			}
		}
		_, body := alice.do("GET", "/approval/requests/"+id, nil)
		status := dataMap(body)["status"]
		if wins != 1 || (codes[0] == 200 && status != "approved") || (codes[1] == 200 && status != "cancelled") {
			t.Fatalf("round %d: codes=%v status=%v, want exactly one winner and matching status", i, codes, status)
		}
	}
}

// Invariant: every designated approver is an active member of the same workspace.
func TestIntegrationApprovalApproversMustBeMembers(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, _, _, _, _ := seedWorkspace(t, srv, spy)

	outsider := newClient(t, srv.URL)
	registerAndLogin(t, outsider, "outsider@elsewhere.io", "Outsider")
	_, me := outsider.do("GET", "/me", nil)
	outsiderID := dataMap(me)["id"].(string)

	resp, body := alice.do("POST", "/approval/definitions", map[string]any{
		"name": "X", "group_name": "G", "approver_type": "specific_users", "approver_ids": []string{outsiderID},
	})
	if resp.StatusCode == 200 || resp.StatusCode == 201 {
		t.Fatalf("a user from another workspace was accepted as approver: %#v", body)
	}
}
