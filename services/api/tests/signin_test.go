package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/lark-platform/api/internal/iam"
	"github.com/lark-platform/api/shared/config"
	"github.com/lark-platform/api/shared/totp"
)

var resetRe = regexp.MustCompile(`token=([A-Za-z0-9_-]+)`)

// fakeGoogle answers the token and profile calls with the given profile.
func fakeGoogle(t *testing.T, profile map[string]any) {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("/token", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"access_token":"x"}`))
	})
	mux.HandleFunc("/me", func(w http.ResponseWriter, _ *http.Request) { _ = json.NewEncoder(w).Encode(profile) })
	srv := httptest.NewServer(mux)
	tokenURL, infoURL := iam.GoogleTokenURL, iam.GoogleUserInfoURL
	iam.GoogleTokenURL, iam.GoogleUserInfoURL = srv.URL+"/token", srv.URL+"/me"
	testConfig = func(c *config.Config) {
		c.GoogleOAuth = config.OAuthConfig{ClientID: "id", ClientSecret: "secret"}
	}
	t.Cleanup(func() {
		srv.Close()
		iam.GoogleTokenURL, iam.GoogleUserInfoURL, testConfig = tokenURL, infoURL, nil
	})
}

// get follows no redirect and returns where the server wanted to go.
func (c *client) get(path string) *url.URL {
	c.t.Helper()
	hc := &http.Client{Jar: c.jar, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := hc.Get(c.base + "/api/v1" + path)
	if err != nil {
		c.t.Fatal(err)
	}
	_ = resp.Body.Close()
	loc, err := resp.Location()
	if err != nil {
		c.t.Fatalf("GET %s: %d without a redirect", path, resp.StatusCode)
	}
	return loc
}

func (c *client) google(next string) *url.URL {
	c.t.Helper()
	state := c.get("/auth/oauth/google?next=" + url.QueryEscape(next)).Query().Get("state")
	return c.get("/auth/oauth/google/callback?code=ok&state=" + state)
}

func status(c *client, method, path string, body any) int {
	r, _ := c.do(method, path, body)
	return r.StatusCode
}

func TestIntegrationGoogleSignIn(t *testing.T) {
	profile := map[string]any{"id": "g-1", "email": "Moi@congty.vn", "verified_email": true, "name": "Người Mới"}
	fakeGoogle(t, profile)
	srv, _, _ := setup(t)

	c := newClient(t, srv.URL)
	if loc := c.google("/docs?id=1"); loc.Host != "web.test" || loc.RequestURI() != "/docs?id=1" {
		t.Fatalf("new person sent to %s", loc)
	}
	if st := status(c, "GET", "/me", nil); st != 200 {
		t.Fatalf("/me after Google: %d", st)
	}
	if loc := newClient(t, srv.URL).google("//evil.test"); loc.Host != "web.test" {
		t.Fatalf("open redirect to %s", loc)
	}

	// A prepared link opened in another browser must not sign that person in.
	state := c.get("/auth/oauth/google").Query().Get("state")
	victim := newClient(t, srv.URL)
	if loc := victim.get("/auth/oauth/google/callback?code=ok&state=" + state); loc.Query().Get("oauth_error") != "expired" {
		t.Fatalf("state from another browser accepted: %s", loc)
	}
	if st := status(victim, "GET", "/me", nil); st != 401 {
		t.Fatalf("victim signed in: %d", st)
	}
}

func TestIntegrationGoogleLinksOnlyProvenMailbox(t *testing.T) {
	profile := map[string]any{"id": "g-2", "email": "an@congty.vn", "verified_email": false, "name": "An"}
	fakeGoogle(t, profile)
	srv, _, _ := setup(t)

	// Someone registers An's address first and stays signed in.
	squatter := newClient(t, srv.URL)
	cred := map[string]string{"email": "an@congty.vn", "password": "supersecret"}
	if st := status(squatter, "POST", "/auth/register", map[string]string{"email": "an@congty.vn", "password": "supersecret", "name": "X"}); st != 201 {
		t.Fatalf("register: %d", st)
	}
	if st := status(squatter, "POST", "/auth/login", cred); st != 200 {
		t.Fatalf("login: %d", st)
	}

	an := newClient(t, srv.URL)
	if loc := an.google("/"); loc.Query().Get("oauth_error") != "unverified" {
		t.Fatalf("unverified mailbox linked: %s", loc)
	}
	profile["verified_email"] = true
	if loc := an.google("/"); loc.Path != "/" || loc.RawQuery != "" {
		t.Fatalf("verified mailbox: %s", loc)
	}
	if st := status(squatter, "GET", "/me", nil); st != 401 {
		t.Fatalf("squatter still signed in: %d", st)
	}
	if st := status(squatter, "POST", "/auth/login", cred); st != 401 {
		t.Fatalf("squatter password still works: %d", st)
	}
}

func TestIntegrationGoogleStillAsksSecondFactor(t *testing.T) {
	t.Setenv("TOTP_ENC_KEY", strings.Repeat("cd", 32))
	fakeGoogle(t, map[string]any{"id": "g-3", "email": "otp@congty.vn", "verified_email": true, "name": "Otp"})
	srv, _, _ := setup(t)
	c := newClient(t, srv.URL)
	c.google("/")
	_, body := c.do("POST", "/auth/2fa/setup", nil)
	code, _ := totp.Code(dataMap(body)["secret"].(string), time.Now())
	_, body = c.do("POST", "/auth/2fa/enable", map[string]string{"code": code})
	recovery := dataMap(body)["recovery_codes"].([]any)[0].(string)

	d := newClient(t, srv.URL)
	loc := d.google("/okr")
	ticket := loc.Query().Get("otp_ticket")
	if ticket == "" || loc.Query().Get("next") != "/okr" || status(d, "GET", "/me", nil) != 401 {
		t.Fatalf("second factor skipped: %s", loc)
	}
	if st := status(d, "POST", "/auth/oauth/otp", map[string]string{"ticket": ticket, "otp": "000000"}); st != 401 {
		t.Fatalf("wrong code: %d", st)
	}
	if st := status(d, "POST", "/auth/oauth/otp", map[string]string{"ticket": ticket, "otp": recovery}); st != 200 || status(d, "GET", "/me", nil) != 200 {
		t.Fatalf("right code: %d", st)
	}
}

func TestIntegrationTurnstileAndPasswordReset(t *testing.T) {
	cf := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"success": r.FormValue("response") == "person" && r.FormValue("secret") == "s"})
	}))
	old := iam.TurnstileVerifyURL
	iam.TurnstileVerifyURL = cf.URL
	testConfig = func(c *config.Config) { c.TurnstileSiteKey, c.TurnstileSecretKey = "k", "s" }
	t.Cleanup(func() { cf.Close(); iam.TurnstileVerifyURL, testConfig = old, nil })
	srv, spy, _ := setup(t)

	c := newClient(t, srv.URL)
	reg := map[string]string{"email": "b@congty.vn", "password": "supersecret", "name": "Bình"}
	for _, bad := range []string{"", "robot"} {
		reg["captcha"] = bad
		if st := status(c, "POST", "/auth/register", reg); st != 403 {
			t.Fatalf("register with captcha %q: %d", bad, st)
		}
	}
	reg["captcha"] = "person"
	if st := status(c, "POST", "/auth/register", reg); st != 201 {
		t.Fatalf("register: %d", st)
	}

	login := func(pw, captcha string) int {
		return status(c, "POST", "/auth/login", map[string]string{"email": "b@congty.vn", "password": pw, "captcha": captcha})
	}
	if st := login("supersecret", ""); st != 200 {
		t.Fatalf("first login must not need the check: %d", st)
	}
	for range 3 {
		if st := login("sai-mat-khau", ""); st != 401 {
			t.Fatalf("wrong password: %d", st)
		}
	}
	if st := login("supersecret", ""); st != 403 {
		t.Fatalf("after 3 wrong passwords: %d, want the check", st)
	}
	if st := login("supersecret", "person"); st != 200 {
		t.Fatalf("with the check: %d", st)
	}
	if st := login("supersecret", ""); st != 200 {
		t.Fatalf("a good login clears the count: %d", st)
	}

	// A new password ends every open session.
	other := newClient(t, srv.URL)
	if st := status(other, "POST", "/auth/password/forgot", map[string]string{"email": "b@congty.vn"}); st != 403 {
		t.Fatalf("forgot without the check: %d", st)
	}
	status(other, "POST", "/auth/password/forgot", map[string]string{"email": "b@congty.vn", "captcha": "person"})
	token := resetRe.FindStringSubmatch(spy.last.Body)[1]
	if st := status(other, "POST", "/auth/password/reset", map[string]string{"token": token, "password": "matkhaumoi"}); st != 204 {
		t.Fatalf("reset: %d", st)
	}
	if st := status(c, "GET", "/me", nil); st != 401 {
		t.Fatalf("old session after reset: %d", st)
	}
}
