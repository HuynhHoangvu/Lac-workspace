package tests

import (
	"strings"
	"testing"
	"time"

	"github.com/lark-platform/api/shared/totp"
)

func TestIntegrationTwoFA(t *testing.T) {
	t.Setenv("TOTP_ENC_KEY", strings.Repeat("cd", 32))
	srv, spy, _ := setup(t)
	a, _, _, _, _ := seedWorkspace(t, srv, spy) // alice is logged in
	const pw = "supersecret"

	_, body := a.do("GET", "/auth/2fa", nil)
	if d := dataMap(body); d["enabled"] != false || d["available"] != true {
		t.Fatalf("status = %#v", d)
	}
	resp, body := a.do("POST", "/auth/2fa/setup", nil)
	if resp.StatusCode != 200 {
		t.Fatalf("setup: %d %#v", resp.StatusCode, body)
	}
	sec := dataMap(body)["secret"].(string)

	// Wrong code must not enable it; a right one does and returns 8 recovery codes.
	if resp, _ := a.do("POST", "/auth/2fa/enable", map[string]string{"code": "000000"}); resp.StatusCode != 422 {
		t.Fatalf("bad enable code: %d, want 422", resp.StatusCode)
	}
	code, _ := totp.Code(sec, time.Now())
	resp, body = a.do("POST", "/auth/2fa/enable", map[string]string{"code": code})
	if resp.StatusCode != 200 {
		t.Fatalf("enable: %d %#v", resp.StatusCode, body)
	}
	rec := dataMap(body)["recovery_codes"].([]any)
	if len(rec) != 8 {
		t.Fatalf("recovery codes = %d, want 8", len(rec))
	}

	// New client: password alone is no longer enough.
	c := newClient(t, srv.URL)
	login := func(otp string) (int, map[string]any) {
		r, b := c.do("POST", "/auth/login", map[string]string{"email": "alice@chat.io", "password": pw, "otp": otp})
		return r.StatusCode, b
	}
	if st, b := login(""); st != 401 || b["error"].(map[string]any)["fields"].(map[string]any)["otp"] != "required" {
		t.Fatalf("login without otp: %d %#v", st, b)
	}
	if st, _ := login("123456"); st != 401 {
		t.Fatalf("login wrong otp: %d, want 401", st)
	}
	// The code used to enable (same 30 s step) is a replay and must be refused.
	if st, _ := login(code); st != 401 {
		t.Fatalf("replayed code: %d, want 401", st)
	}
	// A recovery code logs in once and then is dead.
	rc := rec[0].(string)
	if st, _ := login(rc); st != 200 {
		t.Fatalf("recovery login: %d, want 200", st)
	}
	if st, _ := login(rc); st != 401 {
		t.Fatalf("recovery code reuse: %d, want 401", st)
	}

	// Disabling needs password AND a valid second factor.
	if resp, _ := a.do("POST", "/auth/2fa/disable", map[string]string{"password": "wrong-pass-1", "code": rec[1].(string)}); resp.StatusCode != 401 {
		t.Fatalf("disable wrong pw: %d, want 401", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/auth/2fa/disable", map[string]string{"password": pw, "code": rec[1].(string)}); resp.StatusCode != 204 {
		t.Fatalf("disable: %d, want 204", resp.StatusCode)
	}
	if st, _ := login(""); st != 200 {
		t.Fatalf("login after disable: %d, want 200", st)
	}
}

func TestIntegrationTwoFAUnavailableWithoutKey(t *testing.T) {
	srv, spy, _ := setup(t)
	a, _, _, _, _ := seedWorkspace(t, srv, spy)
	if resp, _ := a.do("POST", "/auth/2fa/setup", nil); resp.StatusCode != 501 {
		t.Fatalf("setup without key: %d, want 501", resp.StatusCode)
	}
}
