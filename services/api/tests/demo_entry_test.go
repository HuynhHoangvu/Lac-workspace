package tests

import (
	"context"
	"testing"
)

// The password-free door opens the sample accounts on the public demo, and nothing anywhere else.
func TestIntegrationDemoEntry(t *testing.T) {
	enter := func(c *client, role string) int {
		resp, _ := c.do("POST", "/auth/demo", map[string]any{"role": role})
		return resp.StatusCode
	}

	srv, _, _ := setup(t)
	registerAndLogin(t, newClient(t, srv.URL), "owner@lac-demo.vn", "Owner")
	if code := enter(newClient(t, srv.URL), "owner"); code != 404 {
		t.Fatalf("outside the demo: %d, want 404", code)
	}

	t.Setenv("DEMO_SEED", "true")
	srv, _, pool := setup(t)
	registerAndLogin(t, newClient(t, srv.URL), "owner@lac-demo.vn", "Owner")
	visitor := newClient(t, srv.URL)
	if code := enter(visitor, "owner"); code != 200 {
		t.Fatalf("on the demo: %d, want 200", code)
	}
	if _, me := visitor.do("GET", "/me", nil); me["data"].(map[string]any)["email"] != "owner@lac-demo.vn" {
		t.Fatalf("signed in as %v", me)
	}
	if code := enter(newClient(t, srv.URL), "owner@lac-demo.vn"); code < 400 || code >= 500 {
		t.Fatalf("a role outside the list: %d, want a refusal", code)
	}
	if _, err := pool.Exec(context.Background(), `UPDATE users SET status='suspended'`); err != nil {
		t.Fatal(err)
	}
	if code := enter(newClient(t, srv.URL), "owner"); code != 403 {
		t.Fatalf("a blocked account: %d, want 403", code)
	}
}
