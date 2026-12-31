package tests

import "testing"

// A new company starts with only the apps it asked for, and the closed ones really refuse calls.
func TestIntegrationWorkspaceStartsWithChosenApps(t *testing.T) {
	srv, _, _ := setup(t)
	c := newClient(t, srv.URL)
	registerAndLogin(t, c, "boss@needs.vn", "Boss")

	resp, out := c.do("POST", "/workspaces", map[string]any{
		"name": "An Phat", "slug": "an-phat", "products": map[string]bool{"okr": false, "approval": true},
	})
	if resp.StatusCode != 201 {
		t.Fatalf("create: %d %v", resp.StatusCode, out)
	}
	c.ws = out["data"].(map[string]any)["id"].(string)

	_, f := c.do("GET", "/admin/features", nil)
	p := f["data"].(map[string]any)["products"].(map[string]any)
	if p["okr"] != false || p["approval"] != true || p["chat"] != true {
		t.Fatalf("apps after creation: %v", p)
	}
	if resp, _ := c.do("GET", "/okr/cycles", nil); resp.StatusCode != 403 {
		t.Fatalf("closed app answered %d, want 403", resp.StatusCode)
	}
}
