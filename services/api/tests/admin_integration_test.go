package tests

import (
	"net/url"
	"testing"
)

func dataMap(body map[string]any) map[string]any { return body["data"].(map[string]any) }
func dataList(body map[string]any) []any         { return body["data"].([]any) }

func errCode(body map[string]any) string {
	e, _ := body["error"].(map[string]any)
	c, _ := e["code"].(string)
	return c
}

func TestIntegrationAdminConsole(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, wsID, _, bobID := seedWorkspace(t, srv, spy)

	// ── role exposure + gating ───────────────────────────────────────────
	_, ws := a.do("GET", "/workspaces", nil)
	if role := dataList(ws)[0].(map[string]any)["my_role"]; role != "OWNER" {
		t.Fatalf("alice my_role = %v, want OWNER", role)
	}
	_, ws = b.do("GET", "/workspaces", nil)
	if role := dataList(ws)[0].(map[string]any)["my_role"]; role != "MEMBER" {
		t.Fatalf("bob my_role = %v, want MEMBER", role)
	}
	for _, p := range []string{"/admin/overview", "/admin/audit-logs", "/admin/settings", "/admin/sessions", "/admin/invitations"} {
		if resp, _ := b.do("GET", p, nil); resp.StatusCode != 403 {
			t.Fatalf("member GET %s: want 403, got %d", p, resp.StatusCode)
		}
	}
	if resp, body := b.do("GET", "/admin/features", nil); resp.StatusCode != 200 || dataMap(body)["products"].(map[string]any)["chat"] != true {
		t.Fatalf("member features: %d %#v", resp.StatusCode, body)
	}

	// ── overview ─────────────────────────────────────────────────────────
	resp, body := a.do("GET", "/admin/overview", nil)
	if resp.StatusCode != 200 {
		t.Fatalf("overview: %d %#v", resp.StatusCode, body)
	}
	if n := dataMap(body)["stats"].(map[string]any)["members_active"].(float64); n != 2 {
		t.Fatalf("members_active = %v, want 2", n)
	}
	if resp, body := a.do("GET", "/admin/analytics?range=30d", nil); resp.StatusCode != 200 || len(dataList(body)) != 30 {
		t.Fatalf("analytics: %d len=%d", resp.StatusCode, len(dataList(body)))
	}

	// ── audit log: filter, paging, tenant isolation ──────────────────────
	_, body = a.do("GET", "/admin/audit-logs?action=member.", nil)
	found := false
	for _, raw := range dataList(body) {
		e := raw.(map[string]any)
		if e["action"] == "member.invited" {
			found = true
		}
		if act := e["action"].(string); act[:7] != "member." {
			t.Fatalf("prefix filter leaked %q", act)
		}
	}
	if !found {
		t.Fatal("member.invited not in audit log")
	}
	_, page1 := a.do("GET", "/admin/audit-logs?limit=1", nil)
	cursor, _ := page1["meta"].(map[string]any)["next_cursor"].(string)
	if cursor == "" || len(dataList(page1)) != 1 {
		t.Fatalf("paging: cursor=%q len=%d", cursor, len(dataList(page1)))
	}
	_, page2 := a.do("GET", "/admin/audit-logs?limit=1&cursor="+url.QueryEscape(cursor), nil)
	if dataList(page2)[0].(map[string]any)["id"] == dataList(page1)[0].(map[string]any)["id"] {
		t.Fatal("cursor did not advance")
	}

	carol := newClient(t, srv.URL)
	registerAndLogin(t, carol, "carol@other.io", "Carol")
	_, cw := carol.do("POST", "/workspaces", map[string]any{"name": "Other", "slug": "otherco"})
	carol.ws = dataMap(cw)["id"].(string)
	_, cl := carol.do("GET", "/admin/audit-logs", nil)
	for _, raw := range dataList(cl) {
		if raw.(map[string]any)["action"] == "member.invited" {
			t.Fatal("audit log leaked another tenant's events")
		}
	}

	// ── invitations: list, revoke, resend ────────────────────────────────
	_, inv := a.do("POST", "/workspaces/"+wsID+"/invitations", map[string]any{"email": "dave@chat.io", "role": "GUEST"})
	invID := dataMap(inv)["id"].(string)
	_, list := a.do("GET", "/admin/invitations?status=pending", nil)
	if len(dataList(list)) != 1 {
		t.Fatalf("pending invitations = %d, want 1", len(dataList(list)))
	}
	if resp, _ := a.do("POST", "/admin/invitations/"+invID+"/resend", nil); resp.StatusCode != 204 {
		t.Fatalf("resend: %d", resp.StatusCode)
	}
	if resp, _ := a.do("DELETE", "/admin/invitations/"+invID, nil); resp.StatusCode != 204 {
		t.Fatalf("revoke: %d", resp.StatusCode)
	}
	_, list = a.do("GET", "/admin/invitations?status=revoked", nil)
	if len(dataList(list)) != 1 {
		t.Fatal("revoked invitation not listed")
	}

	// ── product toggle ───────────────────────────────────────────────────
	if resp, body := a.do("PATCH", "/admin/settings/products", map[string]any{"products": map[string]any{"chat": false}}); resp.StatusCode != 200 {
		t.Fatalf("disable chat: %d %#v", resp.StatusCode, body)
	}
	if resp, body := b.do("GET", "/conversations", nil); resp.StatusCode != 403 || errCode(body) != "PRODUCT_DISABLED" {
		t.Fatalf("chat disabled: want 403 PRODUCT_DISABLED, got %d %#v", resp.StatusCode, body)
	}
	if resp, _ := b.do("GET", "/documents", nil); resp.StatusCode == 403 {
		t.Fatal("docs must stay enabled")
	}
	a.do("PATCH", "/admin/settings/products", map[string]any{"products": map[string]any{"chat": true}})
	if resp, _ := b.do("GET", "/conversations", nil); resp.StatusCode != 200 {
		t.Fatalf("chat re-enabled: %d", resp.StatusCode)
	}
	if resp, _ := a.do("PATCH", "/admin/settings/products", map[string]any{"products": map[string]any{"nope": true}}); resp.StatusCode != 422 {
		t.Fatalf("unknown product: want 422, got %d", resp.StatusCode)
	}

	// ── security policy: invite domains + members can invite ─────────────
	if resp, body := a.do("PATCH", "/admin/settings/security", map[string]any{
		"session_ttl_hours": 0, "invite_domains": []string{"@Chat.io"}, "members_can_invite": true, "guest_allowed": true,
	}); resp.StatusCode != 200 || dataMap(body)["security"].(map[string]any)["invite_domains"].([]any)[0] != "chat.io" {
		t.Fatalf("security: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := a.do("POST", "/workspaces/"+wsID+"/invitations", map[string]any{"email": "eve@elsewhere.io", "role": "MEMBER"}); resp.StatusCode != 403 {
		t.Fatalf("off-domain invite: want 403, got %d", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/workspaces/"+wsID+"/invitations", map[string]any{"email": "frank@chat.io", "role": "MEMBER"}); resp.StatusCode != 201 {
		t.Fatalf("member invite with policy: want 201, got %d", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/workspaces/"+wsID+"/invitations", map[string]any{"email": "gina@chat.io", "role": "ADMIN"}); resp.StatusCode != 403 {
		t.Fatalf("member inviting ADMIN: want 403, got %d", resp.StatusCode)
	}

	// ── suspend / reactivate ─────────────────────────────────────────────
	if resp, _ := b.do("POST", "/admin/members/"+bobID+"/suspend", nil); resp.StatusCode != 403 {
		t.Fatalf("member suspending: want 403, got %d", resp.StatusCode)
	}
	if resp, body := a.do("POST", "/admin/members/"+bobID+"/suspend", nil); resp.StatusCode != 204 {
		t.Fatalf("suspend: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := b.do("GET", "/conversations", nil); resp.StatusCode != 404 {
		t.Fatalf("suspended member: want 404, got %d", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/admin/members/"+bobID+"/reactivate", nil); resp.StatusCode != 204 {
		t.Fatalf("reactivate: %d", resp.StatusCode)
	}
	if resp, _ := b.do("GET", "/conversations", nil); resp.StatusCode != 200 {
		t.Fatalf("reactivated member: %d", resp.StatusCode)
	}

	// ── departments: delete + remove member ──────────────────────────────
	_, d := a.do("POST", "/workspaces/"+wsID+"/departments", map[string]any{"name": "Sales"})
	deptID := dataMap(d)["id"].(string)
	a.do("POST", "/workspaces/"+wsID+"/departments/"+deptID+"/members", map[string]any{"user_id": bobID})
	if _, dm := a.do("GET", "/workspaces/"+wsID+"/department-members", nil); len(dataList(dm)) != 1 {
		t.Fatal("department member not listed")
	}
	if resp, _ := a.do("DELETE", "/workspaces/"+wsID+"/departments/"+deptID+"/members/"+bobID, nil); resp.StatusCode != 204 {
		t.Fatalf("remove dept member: %d", resp.StatusCode)
	}
	if resp, _ := a.do("DELETE", "/workspaces/"+wsID+"/departments/"+deptID, nil); resp.StatusCode != 204 {
		t.Fatalf("delete dept: %d", resp.StatusCode)
	}

	// ── platform mutations are audited ───────────────────────────────────
	if resp, _ := a.do("POST", "/integrations/api-keys", map[string]any{"name": "ci", "scopes": []string{"chat.read"}}); resp.StatusCode != 201 {
		t.Fatalf("create api key: %d", resp.StatusCode)
	}
	if _, body := a.do("GET", "/admin/audit-logs?action=api_key.created", nil); len(dataList(body)) != 1 {
		t.Fatal("api_key.created not audited")
	}

	// ── sessions + sign-out ──────────────────────────────────────────────
	_, ss := a.do("GET", "/admin/sessions", nil)
	current, bobSessions := false, 0
	for _, raw := range dataList(ss) {
		s := raw.(map[string]any)
		if s["current"] == true {
			current = true
		}
		if s["user_id"] == bobID {
			bobSessions++
		}
	}
	if !current || bobSessions == 0 {
		t.Fatalf("sessions: current=%v bob=%d", current, bobSessions)
	}
	if resp, _ := a.do("POST", "/admin/members/"+bobID+"/sign-out", nil); resp.StatusCode != 200 {
		t.Fatalf("sign-out: %d", resp.StatusCode)
	}
	if resp, _ := b.do("GET", "/me", nil); resp.StatusCode != 401 {
		t.Fatalf("signed-out member /me: want 401, got %d", resp.StatusCode)
	}
}
