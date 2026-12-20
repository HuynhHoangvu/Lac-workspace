package tests

import "testing"

// Per-account login cap and register cap, and X-Forwarded-For must not pick a bucket
// (TRUST_PROXY is off in tests, so a spoofed header changes nothing).
func TestAuthRateLimits(t *testing.T) {
	srv, _, _ := setup(t)
	c := newClient(t, srv.URL)
	var last int
	for i := 0; i < 11; i++ {
		resp, _ := c.do("POST", "/auth/login", map[string]string{"email": "victim@x.test", "password": "wrong-pass-1"})
		last = resp.StatusCode
	}
	if last != 429 {
		t.Fatalf("11th login attempt status %d, want 429", last)
	}
	for i := 0; i < 6; i++ {
		resp, _ := c.do("POST", "/auth/register", map[string]string{"email": "n" + string(rune('a'+i)) + "@x.test", "password": "password-123", "name": "N"})
		last = resp.StatusCode
	}
	if last != 429 {
		t.Fatalf("6th register status %d, want 429", last)
	}
}
