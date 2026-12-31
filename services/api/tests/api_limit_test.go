package tests

import "testing"

// One sign-in cannot read without end; another sign-in keeps working.
func TestSignInRequestLimit(t *testing.T) {
	srv, _, _ := setup(t)
	a, b := newClient(t, srv.URL), newClient(t, srv.URL)
	registerAndLogin(t, a, "limit-a@x.test", "A")
	registerAndLogin(t, b, "limit-b@x.test", "B")
	last := 0
	for i := 0; i < 601 && last != 429; i++ {
		resp, _ := a.do("GET", "/me", nil)
		last = resp.StatusCode
	}
	if last != 429 {
		t.Fatalf("601st request status %d, want 429", last)
	}
	if resp, _ := b.do("GET", "/me", nil); resp.StatusCode != 200 {
		t.Fatalf("other sign-in got %d, want 200", resp.StatusCode)
	}
}
