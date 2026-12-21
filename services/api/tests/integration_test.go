// Package tests holds cross-module integration tests. They exercise the real
// HTTP handler against a real Postgres + Redis, so they are skipped unless
//
//	LARK_TEST_DATABASE_URL   (a migrated database — run `make migrate` first)
//	LARK_TEST_REDIS_ADDR
//
// are set. Run with:  go test ./tests -run Integration -count=1
package tests

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/lark-platform/api/infrastructure/db"
	"github.com/lark-platform/api/internal/app"
	"github.com/lark-platform/api/internal/copilot"
	"github.com/lark-platform/api/shared/config"
	"github.com/lark-platform/api/shared/mail"
)

// fakeStorage is a no-op object store; chat tests don't upload real bytes.
type fakeStorage struct{}

func (fakeStorage) Put(context.Context, string, io.Reader, int64, string) error { return nil }
func (fakeStorage) Get(context.Context, string) (io.ReadCloser, error)          { return nil, nil }
func (fakeStorage) SignedGetURL(_ context.Context, k string, _ time.Duration) (string, error) {
	return "http://storage.test/get/" + k, nil
}
func (fakeStorage) SignedPutURL(_ context.Context, k string, _ time.Duration) (string, error) {
	return "http://storage.test/put/" + k, nil
}
func (fakeStorage) Delete(context.Context, string) error { return nil }

// Stat: every object "exists" with a fixed size, except keys ending in missing-upload.bin, which
// stand for "the client never uploaded it".
func (fakeStorage) Stat(_ context.Context, k string) (int64, bool, error) {
	if strings.HasSuffix(k, "missing-upload.bin") {
		return 0, false, nil
	}
	return 2048, true, nil
}

// mailSpy captures the last message sent so tests can read invitation links.
type mailSpy struct{ last mail.Message }

func (m *mailSpy) Send(_ context.Context, msg mail.Message) error { m.last = msg; return nil }

var tokenRe = regexp.MustCompile(`/invitations/([A-Za-z0-9_-]+)/accept`)

func setup(t *testing.T) (*httptest.Server, *mailSpy, *pgxpool.Pool) {
	t.Helper()
	// Webhook receivers in these tests listen on loopback; the SSRF guard is switched off for them
	// (tests that exercise the guard set the variable back to "" after calling setup).
	t.Setenv("ALLOW_PRIVATE_WEBHOOK_TARGETS", "true")
	dsn := os.Getenv("LARK_TEST_DATABASE_URL")
	redisAddr := os.Getenv("LARK_TEST_REDIS_ADDR")
	if dsn == "" || redisAddr == "" {
		t.Skip("set LARK_TEST_DATABASE_URL and LARK_TEST_REDIS_ADDR to run integration tests")
	}

	ctx := context.Background()
	pool, err := db.Connect(ctx, dsn) // same pool config as prod, so RLS is exercised
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	// Clean slate.
	_, err = pool.Exec(ctx, `TRUNCATE
		push_devices, notification_preferences, notifications, mobile_tokens,
		message_reactions, message_attachments, messages, conversation_members, conversations,
		files, audit_logs, resource_permissions, department_members, departments, invitations,
		memberships, tenants, sessions, oauth_identities, email_verifications, password_resets,
		users RESTART IDENTITY CASCADE`)
	if err != nil {
		t.Fatalf("truncate: %v", err)
	}

	rdb := redis.NewClient(&redis.Options{Addr: redisAddr})
	rdb.FlushDB(ctx)

	spy := &mailSpy{}
	cfg := config.Config{
		Env:               "test",
		SessionCookieName: "lark_session",
		SessionTTL:        time.Hour,
		WebBaseURL:        "http://web.test",
		MailFrom:          "test@lark.local",
	}
	if testConfig != nil {
		testConfig(&cfg)
	}
	srv := httptest.NewServer(app.New(ctx, app.Deps{
		Config: cfg, DB: pool, Redis: rdb, Mail: spy, Storage: fakeStorage{}, LLM: testLLM,
	}))
	t.Cleanup(func() { srv.Close(); pool.Close(); _ = rdb.Close() })
	return srv, spy, pool
}

// testLLM is the assistant's model for the next setup(); nil means not configured.
var testLLM copilot.LLM

// testConfig changes the configuration of the next setup(); nil means the defaults.
var testConfig func(*config.Config)

type client struct {
	t      *testing.T
	base   string
	jar    http.CookieJar
	ws     string // sent as X-Workspace-Id when set
	bearer string // sent as Authorization: Bearer when set
}

func newClient(t *testing.T, base string) *client {
	jar, _ := cookiejar.New(nil)
	return &client{t: t, base: base, jar: jar}
}

func (c *client) do(method, path string, body any) (*http.Response, map[string]any) {
	c.t.Helper()
	var r *strings.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		r = strings.NewReader(string(b))
	} else {
		r = strings.NewReader("")
	}
	req, _ := http.NewRequest(method, c.base+"/api/v1"+path, r)
	req.Header.Set("Content-Type", "application/json")
	if c.ws != "" {
		req.Header.Set("X-Workspace-Id", c.ws)
	}
	if c.bearer != "" {
		req.Header.Set("Authorization", "Bearer "+c.bearer)
	}
	hc := &http.Client{Jar: c.jar}
	resp, err := hc.Do(req)
	if err != nil {
		c.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer func() { _ = resp.Body.Close() }()
	var out map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp, out
}

func registerAndLogin(t *testing.T, c *client, email, name string) {
	t.Helper()
	if resp, _ := c.do("POST", "/auth/register",
		map[string]any{"email": email, "password": "supersecret", "name": name}); resp.StatusCode != 201 {
		t.Fatalf("register %s: %d", email, resp.StatusCode)
	}
	if resp, _ := c.do("POST", "/auth/login",
		map[string]any{"email": email, "password": "supersecret"}); resp.StatusCode != 200 {
		t.Fatalf("login %s: %d", email, resp.StatusCode)
	}
}

func TestIntegrationMobileTokenLifecycle(t *testing.T) {
	srv, _, _ := setup(t)
	web := newClient(t, srv.URL)
	registerAndLogin(t, web, "mobile@test.io", "Mobile User")

	mobile := newClient(t, srv.URL)
	resp, body := mobile.do("POST", "/auth/token", map[string]any{
		"email": "mobile@test.io", "password": "supersecret", "device_label": "Android test",
	})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("issue mobile token: %d %#v", resp.StatusCode, body)
	}
	issued := body["data"].(map[string]any)
	access := issued["access_token"].(string)
	refresh := issued["refresh_token"].(string)
	if access == "" || refresh == "" {
		t.Fatal("mobile token pair is empty")
	}

	mobile.bearer = access
	if resp, _ := mobile.do("GET", "/me", nil); resp.StatusCode != http.StatusOK {
		t.Fatalf("access token /me: %d", resp.StatusCode)
	}
	if resp, sessions := mobile.do("GET", "/auth/sessions", nil); resp.StatusCode != http.StatusOK {
		t.Fatalf("list device sessions: %d %#v", resp.StatusCode, sessions)
	}

	mobile.bearer = ""
	resp, body = mobile.do("POST", "/auth/refresh", map[string]any{"refresh_token": refresh})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("refresh: %d %#v", resp.StatusCode, body)
	}
	rotated := body["data"].(map[string]any)
	newAccess := rotated["access_token"].(string)
	newRefresh := rotated["refresh_token"].(string)
	if newAccess == access || newRefresh == refresh {
		t.Fatal("refresh did not rotate both tokens")
	}
	if resp, _ := mobile.do("POST", "/auth/refresh", map[string]any{"refresh_token": refresh}); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("old refresh token want 401, got %d", resp.StatusCode)
	}

	mobile.bearer = access
	if resp, _ := mobile.do("GET", "/me", nil); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("old access token want 401, got %d", resp.StatusCode)
	}
	mobile.bearer = newAccess
	if resp, _ := mobile.do("POST", "/auth/token/revoke", nil); resp.StatusCode != http.StatusNoContent {
		t.Fatalf("revoke current device: %d", resp.StatusCode)
	}
	if resp, _ := mobile.do("GET", "/me", nil); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("revoked access want 401, got %d", resp.StatusCode)
	}
}

func TestIntegrationMessageNotificationInbox(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, bob := newClient(t, srv.URL), newClient(t, srv.URL)
	registerAndLogin(t, alice, "notify-alice@test.io", "Alice")
	registerAndLogin(t, bob, "notify-bob@test.io", "Bob")

	resp, body := alice.do("POST", "/workspaces", map[string]any{"name": "Notify", "slug": "notify"})
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create workspace: %d", resp.StatusCode)
	}
	workspaceID := body["data"].(map[string]any)["id"].(string)
	if resp, _ := alice.do("POST", "/workspaces/"+workspaceID+"/invitations", map[string]any{"email": "notify-bob@test.io", "role": "MEMBER"}); resp.StatusCode != http.StatusCreated {
		t.Fatalf("invite Bob: %d", resp.StatusCode)
	}
	match := tokenRe.FindStringSubmatch(spy.last.Body)
	if match == nil {
		t.Fatal("invitation token missing")
	}
	if resp, _ := bob.do("POST", "/invitations/"+match[1]+"/accept", nil); resp.StatusCode != http.StatusOK {
		t.Fatalf("accept: %d", resp.StatusCode)
	}

	alice.ws, bob.ws = workspaceID, workspaceID
	_, membersBody := alice.do("GET", "/workspaces/"+workspaceID+"/members", nil)
	var bobID string
	for _, raw := range membersBody["data"].([]any) {
		member := raw.(map[string]any)
		if member["email"] == "notify-bob@test.io" {
			bobID = member["user_id"].(string)
		}
	}
	if bobID == "" {
		t.Fatal("Bob missing from workspace")
	}

	resp, body = alice.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID})
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create DM: %d %#v", resp.StatusCode, body)
	}
	conversationID := body["data"].(map[string]any)["id"].(string)
	if resp, _ := alice.do("POST", "/conversations/"+conversationID+"/messages", map[string]any{"content": "Chào Bob từ Lạc"}); resp.StatusCode != http.StatusCreated {
		t.Fatalf("send message: %d", resp.StatusCode)
	}

	var notificationID string
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		resp, inbox := bob.do("GET", "/notifications", nil)
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("notification inbox: %d", resp.StatusCode)
		}
		items, _ := inbox["data"].([]any)
		if len(items) > 0 {
			notificationID = items[0].(map[string]any)["id"].(string)
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if notificationID == "" {
		t.Fatal("message notification was not delivered")
	}
	if resp, count := bob.do("GET", "/notifications/unread-count", nil); resp.StatusCode != http.StatusOK || count["data"].(map[string]any)["count"].(float64) != 1 {
		t.Fatalf("unread count want 1: status=%d body=%#v", resp.StatusCode, count)
	}
	if resp, _ := bob.do("POST", "/notifications/"+notificationID+"/read", nil); resp.StatusCode != http.StatusNoContent {
		t.Fatalf("mark read: %d", resp.StatusCode)
	}
	if resp, count := bob.do("GET", "/notifications/unread-count", nil); resp.StatusCode != http.StatusOK || count["data"].(map[string]any)["count"].(float64) != 0 {
		t.Fatalf("unread count want 0: status=%d body=%#v", resp.StatusCode, count)
	}

	if resp, preferences := bob.do("GET", "/notifications/preferences", nil); resp.StatusCode != http.StatusOK || preferences["data"].(map[string]any)["in_app_messages"] != true {
		t.Fatalf("default notification preferences: status=%d body=%#v", resp.StatusCode, preferences)
	}
	if resp, preferences := bob.do("PATCH", "/notifications/preferences", map[string]any{
		"in_app_messages": false, "push_messages": true, "email_digest": "daily",
	}); resp.StatusCode != http.StatusOK || preferences["data"].(map[string]any)["email_digest"] != "daily" {
		t.Fatalf("update notification preferences: status=%d body=%#v", resp.StatusCode, preferences)
	}
	if resp, _ := alice.do("POST", "/conversations/"+conversationID+"/messages", map[string]any{"content": "This message is muted by preference"}); resp.StatusCode != http.StatusCreated {
		t.Fatalf("send muted notification message: %d", resp.StatusCode)
	}
	time.Sleep(100 * time.Millisecond)
	if resp, count := bob.do("GET", "/notifications/unread-count", nil); resp.StatusCode != http.StatusOK || count["data"].(map[string]any)["count"].(float64) != 0 {
		t.Fatalf("disabled in-app notifications should remain zero: status=%d body=%#v", resp.StatusCode, count)
	}

	resp, device := bob.do("POST", "/notifications/devices", map[string]any{
		"platform": "android", "provider": "fcm", "push_token": "integration-fcm-token", "device_label": "Pixel Test",
	})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("register push device: %d %#v", resp.StatusCode, device)
	}
	deviceID := device["data"].(map[string]any)["id"].(string)
	if resp, devices := bob.do("GET", "/notifications/devices", nil); resp.StatusCode != http.StatusOK || len(devices["data"].([]any)) != 1 {
		t.Fatalf("list push devices: status=%d body=%#v", resp.StatusCode, devices)
	}
	if resp, _ := bob.do("DELETE", "/notifications/devices/"+deviceID, nil); resp.StatusCode != http.StatusNoContent {
		t.Fatalf("revoke push device: %d", resp.StatusCode)
	}
}

func TestIntegrationWorkspaceLifecycleAndIsolation(t *testing.T) {
	srv, spy, _ := setup(t)

	a := newClient(t, srv.URL)
	b := newClient(t, srv.URL)

	// Register + login both users.
	registerAndLogin(t, a, "alice@test.io", "Alice")
	registerAndLogin(t, b, "bob@test.io", "Bob")

	// Alice creates a workspace.
	resp, body := a.do("POST", "/workspaces", map[string]any{"name": "Acme", "slug": "acme"})
	if resp.StatusCode != 201 {
		t.Fatalf("create workspace: %d", resp.StatusCode)
	}
	data, _ := body["data"].(map[string]any)
	ws, _ := data["id"].(string)
	if ws == "" {
		t.Fatal("no workspace id")
	}

	// Alice can read it.
	if resp, _ := a.do("GET", "/workspaces/"+ws, nil); resp.StatusCode != 200 {
		t.Fatalf("owner read: %d", resp.StatusCode)
	}

	// Bob is not a member -> 404 (isolation: existence not revealed).
	if resp, _ := b.do("GET", "/workspaces/"+ws, nil); resp.StatusCode != 404 {
		t.Fatalf("non-member read want 404, got %d", resp.StatusCode)
	}

	// Alice invites Bob as MEMBER.
	if resp, _ := a.do("POST", "/workspaces/"+ws+"/invitations",
		map[string]any{"email": "bob@test.io", "role": "MEMBER"}); resp.StatusCode != 201 {
		t.Fatalf("invite: %d", resp.StatusCode)
	}
	m := tokenRe.FindStringSubmatch(spy.last.Body)
	if m == nil {
		t.Fatalf("no invite token in mail body: %q", spy.last.Body)
	}
	token := m[1]

	// Bob accepts.
	if resp, _ := b.do("POST", "/invitations/"+token+"/accept", nil); resp.StatusCode != 200 {
		t.Fatalf("accept: %d", resp.StatusCode)
	}

	// Bob can now read the workspace.
	if resp, _ := b.do("GET", "/workspaces/"+ws, nil); resp.StatusCode != 200 {
		t.Fatalf("member read after accept: %d", resp.StatusCode)
	}

	// Find Alice's user id from the member list.
	_, list := a.do("GET", "/workspaces/"+ws+"/members", nil)
	members, _ := list["data"].([]any)
	var aliceID string
	for _, raw := range members {
		mm, _ := raw.(map[string]any)
		if mm["email"] == "alice@test.io" {
			aliceID, _ = mm["user_id"].(string)
		}
	}
	if aliceID == "" {
		t.Fatal("alice not in member list")
	}

	// Bob (MEMBER) cannot change roles -> 403.
	if resp, _ := b.do("PATCH", "/workspaces/"+ws+"/members/"+aliceID,
		map[string]any{"role": "MEMBER"}); resp.StatusCode != 403 {
		t.Fatalf("member role change want 403, got %d", resp.StatusCode)
	}

	// Find Bob's id, then Alice (OWNER) promotes him -> 204.
	var bobID string
	for _, raw := range members {
		mm, _ := raw.(map[string]any)
		if mm["email"] == "bob@test.io" {
			bobID, _ = mm["user_id"].(string)
		}
	}
	if resp, _ := a.do("PATCH", "/workspaces/"+ws+"/members/"+bobID,
		map[string]any{"role": "ADMIN"}); resp.StatusCode != 204 {
		t.Fatalf("owner promote bob want 204, got %d", resp.StatusCode)
	}

	// ── departments: create a tree, then reparent and check the path ──────
	mkDept := func(name string, parent *string) string {
		body := map[string]any{"name": name}
		if parent != nil {
			body["parent_id"] = *parent
		}
		resp, out := a.do("POST", "/workspaces/"+ws+"/departments", body)
		if resp.StatusCode != 201 {
			t.Fatalf("create dept %s: %d", name, resp.StatusCode)
		}
		d, _ := out["data"].(map[string]any)
		id, _ := d["id"].(string)
		return id
	}
	eng := mkDept("Engineering", nil)
	backend := mkDept("Backend", &eng)
	platform := mkDept("Platform", nil)

	// Move Backend under Platform.
	if resp, out := a.do("PATCH", "/workspaces/"+ws+"/departments/"+backend,
		map[string]any{"name": "Backend", "reparent": true, "parent_id": platform}); resp.StatusCode != 200 {
		t.Fatalf("move dept: %d", resp.StatusCode)
	} else {
		d, _ := out["data"].(map[string]any)
		if got, _ := d["path"].(string); got != platform {
			t.Fatalf("moved dept path = %q, want %q", got, platform)
		}
	}

	// A move that would create a cycle is rejected.
	if resp, _ := a.do("PATCH", "/workspaces/"+ws+"/departments/"+platform,
		map[string]any{"name": "Platform", "reparent": true, "parent_id": backend}); resp.StatusCode != 400 {
		t.Fatalf("cycle move want 400, got %d", resp.StatusCode)
	}
}

// seedWorkspace registers two users, creates a workspace owned by the first,
// invites and accepts the second, and returns clients scoped to that workspace
// plus the two user ids.
func seedWorkspace(t *testing.T, srv *httptest.Server, spy *mailSpy) (a, b *client, wsID, aliceID, bobID string) {
	t.Helper()
	a = newClient(t, srv.URL)
	b = newClient(t, srv.URL)
	registerAndLogin(t, a, "alice@chat.io", "Alice")
	registerAndLogin(t, b, "bob@chat.io", "Bob")

	resp, body := a.do("POST", "/workspaces", map[string]any{"name": "ChatCo", "slug": "chatco"})
	if resp.StatusCode != 201 {
		t.Fatalf("create ws: %d", resp.StatusCode)
	}
	wsID = body["data"].(map[string]any)["id"].(string)
	a.ws, b.ws = wsID, wsID

	if resp, _ := a.do("POST", "/workspaces/"+wsID+"/invitations",
		map[string]any{"email": "bob@chat.io", "role": "MEMBER"}); resp.StatusCode != 201 {
		t.Fatalf("invite: %d", resp.StatusCode)
	}
	token := tokenRe.FindStringSubmatch(spy.last.Body)[1]
	if resp, _ := b.do("POST", "/invitations/"+token+"/accept", nil); resp.StatusCode != 200 {
		t.Fatalf("accept: %d", resp.StatusCode)
	}

	_, list := a.do("GET", "/workspaces/"+wsID+"/members", nil)
	for _, raw := range list["data"].([]any) {
		m := raw.(map[string]any)
		switch m["email"] {
		case "alice@chat.io":
			aliceID = m["user_id"].(string)
		case "bob@chat.io":
			bobID = m["user_id"].(string)
		}
	}
	a.do("PATCH", "/admin/settings/products", map[string]any{"products": map[string]any{"logistics": true, "webinar": true}}) // off by default; these tests cover them
	return
}

func TestIntegrationChat(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, wsID, _, bobID := seedWorkspace(t, srv, spy)
	_ = wsID

	// DIRECT conversation, with dedup.
	resp, body := a.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID})
	if resp.StatusCode != 201 {
		t.Fatalf("create direct: %d", resp.StatusCode)
	}
	cid := body["data"].(map[string]any)["id"].(string)
	_, body2 := a.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID})
	if got := body2["data"].(map[string]any)["id"].(string); got != cid {
		t.Fatalf("direct not deduped: %s vs %s", got, cid)
	}
	// The web app reads member_ids straight from both responses (new and deduped).
	for _, b := range []map[string]any{body, body2} {
		if ids, _ := b["data"].(map[string]any)["member_ids"].([]any); len(ids) != 2 {
			t.Fatalf("create direct member_ids = %v, want 2 ids", b["data"])
		}
	}

	// Alice sends a message.
	resp, mb := a.do("POST", "/conversations/"+cid+"/messages", map[string]any{"content": "hi bob"})
	if resp.StatusCode != 201 {
		t.Fatalf("send: %d", resp.StatusCode)
	}
	m1 := mb["data"].(map[string]any)["id"].(string)

	// Bob sees it and has unread=1.
	_, lb := b.do("GET", "/conversations/"+cid+"/messages", nil)
	if n := len(lb["data"].([]any)); n != 1 {
		t.Fatalf("bob message count = %d", n)
	}
	_, cl := b.do("GET", "/conversations", nil)
	if u := cl["data"].([]any)[0].(map[string]any)["unread_count"].(float64); u != 1 {
		t.Fatalf("unread = %v, want 1", u)
	}

	// Bob reads up to m1 -> unread=0.
	if resp, _ := b.do("POST", "/conversations/"+cid+"/read", map[string]any{"message_id": m1}); resp.StatusCode != 204 {
		t.Fatalf("read: %d", resp.StatusCode)
	}
	_, cl2 := b.do("GET", "/conversations", nil)
	if u := cl2["data"].([]any)[0].(map[string]any)["unread_count"].(float64); u != 0 {
		t.Fatalf("unread after read = %v, want 0", u)
	}

	// Thread reply.
	if resp, _ := a.do("POST", "/conversations/"+cid+"/messages",
		map[string]any{"content": "re", "parent_message_id": m1}); resp.StatusCode != 201 {
		t.Fatalf("thread reply: %d", resp.StatusCode)
	}

	// Reaction from bob shows up for alice.
	if resp, _ := b.do("POST", "/messages/"+m1+"/reactions", map[string]any{"emoji": "👍"}); resp.StatusCode != 204 {
		t.Fatalf("react: %d", resp.StatusCode)
	}
	_, la := a.do("GET", "/conversations/"+cid+"/messages", nil)
	var found bool
	for _, raw := range la["data"].([]any) {
		m := raw.(map[string]any)
		if m["id"] == m1 {
			if rs, ok := m["reactions"].([]any); ok && len(rs) == 1 {
				found = true
			}
		}
	}
	if !found {
		t.Fatal("reaction not visible to alice")
	}

	// Isolation: a GROUP with only alice is invisible to bob.
	_, gb := a.do("POST", "/conversations", map[string]any{"type": "GROUP", "title": "solo"})
	gid := gb["data"].(map[string]any)["id"].(string)
	if resp, _ := b.do("GET", "/conversations/"+gid+"/messages", nil); resp.StatusCode != 404 {
		t.Fatalf("non-member reads group want 404, got %d", resp.StatusCode)
	}
}

func TestIntegrationDocs(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, wsID, _, bobID := seedWorkspace(t, srv, spy)

	// Wiki space + a workspace-visible document.
	_, sb := a.do("POST", "/wiki/spaces", map[string]any{"name": "Engineering"})
	spaceID := sb["data"].(map[string]any)["id"].(string)

	_, db := a.do("POST", "/documents", map[string]any{"title": "Runbook", "space_id": spaceID})
	docID := db["data"].(map[string]any)["id"].(string)

	// Member can read a workspace doc.
	if resp, _ := b.do("GET", "/documents/"+docID, nil); resp.StatusCode != 200 {
		t.Fatalf("member read workspace doc: %d", resp.StatusCode)
	}

	// Private doc is invisible to the member until granted.
	_, pb := a.do("POST", "/documents", map[string]any{"title": "Secrets", "visibility": "private"})
	privID := pb["data"].(map[string]any)["id"].(string)
	if resp, _ := b.do("GET", "/documents/"+privID, nil); resp.StatusCode != 404 {
		t.Fatalf("private doc leak: %d", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/documents/"+privID+"/permissions",
		map[string]any{"user_id": bobID, "action": "read"}); resp.StatusCode != 204 {
		t.Fatalf("grant: %d", resp.StatusCode)
	}
	if resp, _ := b.do("GET", "/documents/"+privID, nil); resp.StatusCode != 200 {
		t.Fatalf("member read after grant: %d", resp.StatusCode)
	}

	// Content save feeds full-text search.
	if resp, _ := a.do("PUT", "/documents/"+docID+"/content",
		map[string]any{"text": "how to restart the quantum flux capacitor"}); resp.StatusCode != 204 {
		t.Fatalf("save content: %d", resp.StatusCode)
	}
	_, srb := b.do("GET", "/search?q=quantum%20flux", nil)
	hits := srb["data"].([]any)
	if len(hits) != 1 || hits[0].(map[string]any)["id"] != docID {
		t.Fatalf("search miss: %v", srb["data"])
	}

	// Private doc content is not searchable by a reader without... actually a
	// read grant DOES expose it in search; verify a non-granted term stays private.
	if resp, _ := a.do("PUT", "/documents/"+privID+"/content",
		map[string]any{"text": "codeword platypus"}); resp.StatusCode != 204 {
		t.Fatalf("save private content: %d", resp.StatusCode)
	}
	c := newClient(t, srv.URL)
	registerAndLogin(t, c, "carol@chat.io", "Carol")
	c.ws = wsID
	// carol isn't a workspace member -> her tenant-scoped calls 404.
	if resp, _ := c.do("GET", "/search?q=platypus", nil); resp.StatusCode != 404 {
		t.Fatalf("non-member search want 404, got %d", resp.StatusCode)
	}

	// Collab token reflects write capability.
	_, ct := a.do("POST", "/documents/"+docID+"/collab-token", nil)
	token := ct["data"].(map[string]any)["token"].(string)
	_, vr := a.do("POST", "/internal/collab/verify", map[string]any{"token": token})
	if vr["data"].(map[string]any)["can_write"].(bool) != true {
		t.Fatal("owner collab token should allow writes")
	}
	_, bct := b.do("POST", "/documents/"+privID+"/collab-token", nil) // bob has read-only grant
	btoken := bct["data"].(map[string]any)["token"].(string)
	_, bvr := a.do("POST", "/internal/collab/verify", map[string]any{"token": btoken})
	if bvr["data"].(map[string]any)["can_write"].(bool) != false {
		t.Fatal("read-only grant must not allow collab writes")
	}

	// Tree: a child document shows up in the space listing.
	a.do("POST", "/documents", map[string]any{"title": "Deploys", "space_id": spaceID, "parent_id": docID})
	_, tr := a.do("GET", "/documents?space_id="+spaceID, nil)
	if n := len(tr["data"].([]any)); n != 2 {
		t.Fatalf("space tree size = %d, want 2", n)
	}
}

func TestIntegrationBase(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, wsID, _, _ := seedWorkspace(t, srv, spy)

	// A base with a table (which auto-creates a primary field + a Grid view).
	_, bb := a.do("POST", "/bases", map[string]any{"name": "CRM"})
	baseID := bb["data"].(map[string]any)["id"].(string)

	_, tb := a.do("POST", "/bases/"+baseID+"/tables", map[string]any{"name": "Leads"})
	td := tb["data"].(map[string]any)
	tableID := td["table"].(map[string]any)["id"].(string)
	primary := td["field"].(map[string]any)["id"].(string)
	gridView := td["view"].(map[string]any)["id"].(string)

	// Dynamic fields.
	_, sf := a.do("POST", "/tables/"+tableID+"/fields", map[string]any{
		"name": "Stage", "type": "SINGLE_SELECT",
		"config": map[string]any{"options": []any{
			map[string]any{"id": "s1", "name": "New"},
			map[string]any{"id": "s2", "name": "Won"},
		}},
	})
	stage := sf["data"].(map[string]any)["id"].(string)
	_, nf := a.do("POST", "/tables/"+tableID+"/fields", map[string]any{"name": "Score", "type": "NUMBER"})
	score := nf["data"].(map[string]any)["id"].(string)

	mkRec := func(name, st string, sc float64) {
		if resp, _ := a.do("POST", "/tables/"+tableID+"/records",
			map[string]any{"data": map[string]any{primary: name, stage: st, score: sc}}); resp.StatusCode != 201 {
			t.Fatalf("create record %s: %d", name, resp.StatusCode)
		}
	}
	mkRec("Acme", "s1", 10)
	mkRec("Globex", "s2", 50)
	mkRec("Initech", "s1", 5)

	// Unfiltered grid: all three.
	_, gr := a.do("GET", "/views/"+gridView+"/records", nil)
	if n := len(gr["data"].([]any)); n != 3 {
		t.Fatalf("grid rows = %d, want 3", n)
	}

	// Filter Stage = New, sort Score desc -> Acme(10) then Initech(5).
	a.do("PATCH", "/views/"+gridView, map[string]any{
		"name": "Grid",
		"config": map[string]any{
			"filters": []any{map[string]any{"field_id": stage, "op": "eq", "value": "s1"}},
			"sorts":   []any{map[string]any{"field_id": score, "direction": "desc"}},
		},
	})
	_, fr := a.do("GET", "/views/"+gridView+"/records", nil)
	rows := fr["data"].([]any)
	if len(rows) != 2 {
		t.Fatalf("filtered rows = %d, want 2", len(rows))
	}
	if got := rows[0].(map[string]any)["data"].(map[string]any)[primary]; got != "Acme" {
		t.Fatalf("sort order wrong, first = %v", got)
	}

	// Same records, a Kanban view grouped by Stage — no data duplication.
	_, kv := a.do("POST", "/tables/"+tableID+"/views", map[string]any{
		"name": "Board", "type": "KANBAN",
		"config": map[string]any{"group_by_field_id": stage},
	})
	kid := kv["data"].(map[string]any)["id"].(string)
	_, kr := a.do("GET", "/views/"+kid+"/records", nil)
	if n := len(kr["data"].([]any)); n != 3 {
		t.Fatalf("kanban rows = %d, want 3", n)
	}

	// A GUEST may read but not write.
	if resp, _ := a.do("POST", "/workspaces/"+wsID+"/invitations",
		map[string]any{"email": "guest@base.io", "role": "GUEST"}); resp.StatusCode != 201 {
		t.Fatalf("invite guest: %d", resp.StatusCode)
	}
	gtok := tokenRe.FindStringSubmatch(spy.last.Body)[1] // capture before register overwrites spy
	g := newClient(t, srv.URL)
	registerAndLogin(t, g, "guest@base.io", "Guest")
	g.ws = wsID
	g.do("POST", "/invitations/"+gtok+"/accept", nil)
	if resp, _ := g.do("GET", "/views/"+gridView+"/records", nil); resp.StatusCode != 200 {
		t.Fatalf("guest read: %d", resp.StatusCode)
	}
	if resp, _ := g.do("POST", "/bases", map[string]any{"name": "nope"}); resp.StatusCode != 403 {
		t.Fatalf("guest write want 403, got %d", resp.StatusCode)
	}

	// Isolation: bob's other workspace sees no bases from this one.
	_, wb := b.do("POST", "/workspaces", map[string]any{"name": "Other", "slug": "other-co"})
	otherWS := wb["data"].(map[string]any)["id"].(string)
	b.ws = otherWS
	_, ob := b.do("GET", "/bases", nil)
	if n := len(ob["data"].([]any)); n != 0 {
		t.Fatalf("cross-tenant base leak: %d", n)
	}
}

type whRecorder struct {
	mu   sync.Mutex
	reqs []whReq
}
type whReq struct {
	event string
	sig   string
	body  []byte
}

func (w *whRecorder) count() int { w.mu.Lock(); defer w.mu.Unlock(); return len(w.reqs) }
func (w *whRecorder) first() whReq {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.reqs[0]
}

func TestIntegrationPlatform(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, wsID, _, bobID := seedWorkspace(t, srv, spy)

	rec := &whRecorder{}
	recv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		rec.mu.Lock()
		rec.reqs = append(rec.reqs, whReq{
			event: r.Header.Get("X-Lark-Event"),
			sig:   r.Header.Get("X-Lark-Signature"),
			body:  body,
		})
		rec.mu.Unlock()
		w.WriteHeader(200)
	}))
	defer recv.Close()

	// Webhook for message.created.
	_, wb := a.do("POST", "/integrations/webhooks",
		map[string]any{"url": recv.URL, "event_types": []string{"message.created"}})
	whd := wb["data"].(map[string]any)
	whID := whd["id"].(string)
	secret := whd["secret"].(string)

	// Trigger the event.
	_, cb := a.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID})
	cid := cb["data"].(map[string]any)["id"].(string)
	a.do("POST", "/conversations/"+cid+"/messages", map[string]any{"content": "ping"})

	// Wait for delivery.
	deadline := time.Now().Add(5 * time.Second)
	for rec.count() == 0 && time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
	}
	if rec.count() == 0 {
		t.Fatal("webhook never delivered")
	}
	got := rec.first()
	if got.event != "message.created" {
		t.Fatalf("event header = %q", got.event)
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(got.body)
	want := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	if got.sig != want {
		t.Fatalf("bad signature\n got %s\nwant %s", got.sig, want)
	}
	var env map[string]any
	_ = json.Unmarshal(got.body, &env)
	if env["type"] != "message.created" || env["tenant_id"] != wsID {
		t.Fatalf("bad envelope: %s", got.body)
	}

	// Delivery log records success.
	_, dl := a.do("GET", "/integrations/webhooks/"+whID+"/deliveries", nil)
	ds := dl["data"].([]any)
	if len(ds) != 1 || ds[0].(map[string]any)["status"] != "delivered" {
		t.Fatalf("delivery log: %v", dl["data"])
	}

	// API key limited to chat.read.
	_, kb := a.do("POST", "/integrations/api-keys",
		map[string]any{"name": "readonly", "scopes": []string{"chat.read"}, "role": "MEMBER"})
	keySecret := kb["data"].(map[string]any)["secret"].(string)

	k := newClient(t, srv.URL)
	k.bearer = keySecret
	if resp, _ := k.do("GET", "/conversations", nil); resp.StatusCode != 200 {
		t.Fatalf("key read want 200, got %d", resp.StatusCode)
	}
	if resp, _ := k.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID}); resp.StatusCode != 403 {
		t.Fatalf("key write want 403 (no chat.write), got %d", resp.StatusCode)
	}

	// Bot token.
	_, bt := a.do("POST", "/integrations/bots",
		map[string]any{"name": "Helper", "scopes": []string{"chat.read"}})
	botToken := bt["data"].(map[string]any)["token"].(string)
	bot := newClient(t, srv.URL)
	bot.bearer = botToken
	if resp, _ := bot.do("GET", "/conversations", nil); resp.StatusCode != 200 {
		t.Fatalf("bot read want 200, got %d", resp.StatusCode)
	}

	// A MEMBER may not manage integrations.
	if resp, _ := b.do("GET", "/integrations/api-keys", nil); resp.StatusCode != 403 {
		t.Fatalf("member integrations access want 403, got %d", resp.StatusCode)
	}
}

func pollRun(t *testing.T, c *client, autoID string) map[string]any {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		_, rr := c.do("GET", "/automations/"+autoID+"/runs", nil)
		runs, _ := rr["data"].([]any)
		if len(runs) > 0 {
			r := runs[0].(map[string]any)
			if r["status"] != "running" {
				return r
			}
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("automation run never finished")
	return nil
}

func TestIntegrationAutomation(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, bobID := seedWorkspace(t, srv, spy)

	rec := &whRecorder{}
	recv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		rec.mu.Lock()
		rec.reqs = append(rec.reqs, whReq{body: body})
		rec.mu.Unlock()
		w.WriteHeader(200)
	}))
	defer recv.Close()

	// A DIRECT conversation the automation will post into.
	_, cb := a.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID})
	cid := cb["data"].(map[string]any)["id"].(string)

	// webhook-triggered automation: condition -> send_message -> call_webhook.
	_, ab := a.do("POST", "/automations", map[string]any{"name": "Deal won", "trigger_type": "webhook"})
	autoID := ab["data"].(map[string]any)["id"].(string)

	if resp, _ := a.do("PUT", "/automations/"+autoID+"/steps", map[string]any{
		"steps": []any{
			map[string]any{"kind": "condition", "config": map[string]any{"field": "event.stage", "op": "eq", "value": "won"}},
			map[string]any{"kind": "action", "config": map[string]any{
				"type": "send_message", "conversation_id": cid, "content": "deal {{event.name}} won",
			}},
			map[string]any{"kind": "action", "config": map[string]any{
				"type": "call_webhook", "url": recv.URL, "body": map[string]any{"deal": "{{event.name}}"},
			}},
		},
	}); resp.StatusCode != 204 {
		t.Fatalf("set steps: %d", resp.StatusCode)
	}

	// Fire it — condition met.
	if resp, _ := a.do("POST", "/automations/"+autoID+"/trigger",
		map[string]any{"stage": "won", "name": "Acme"}); resp.StatusCode != 200 {
		t.Fatalf("trigger: %d", resp.StatusCode)
	}
	run := pollRun(t, a, autoID)
	if run["status"] != "success" {
		t.Fatalf("run status = %v (%v)", run["status"], run["error"])
	}

	_, lm := a.do("GET", "/conversations/"+cid+"/messages", nil)
	msgs := lm["data"].([]any)
	if len(msgs) != 1 || msgs[0].(map[string]any)["content"] != "deal Acme won" {
		t.Fatalf("automation message wrong: %v", lm["data"])
	}
	if rec.count() != 1 {
		t.Fatalf("call_webhook not delivered: %d", rec.count())
	}
	if !strings.Contains(string(rec.first().body), `"deal":"Acme"`) {
		t.Fatalf("call_webhook body: %s", rec.first().body)
	}

	// Fire it — condition NOT met -> skipped, no extra message.
	a.do("POST", "/automations/"+autoID+"/trigger", map[string]any{"stage": "lost", "name": "X"})
	run2 := pollRun(t, a, autoID)
	if run2["status"] != "skipped" {
		t.Fatalf("expected skipped, got %v", run2["status"])
	}
	_, lm2 := a.do("GET", "/conversations/"+cid+"/messages", nil)
	if n := len(lm2["data"].([]any)); n != 1 {
		t.Fatalf("skipped run still sent a message: %d", n)
	}

	// event-triggered automation: record.created -> create_document.
	_, eb := a.do("POST", "/automations", map[string]any{
		"name": "On new row", "trigger_type": "event",
		"trigger_config": map[string]any{"event_type": "record.created"},
	})
	evAuto := eb["data"].(map[string]any)["id"].(string)
	a.do("PUT", "/automations/"+evAuto+"/steps", map[string]any{
		"steps": []any{
			map[string]any{"kind": "action", "config": map[string]any{
				"type": "create_document", "title": "row {{event.id}}",
			}},
		},
	})

	// Create a base row -> emits record.created -> engine runs -> a doc appears.
	_, bsb := a.do("POST", "/bases", map[string]any{"name": "B"})
	baseID := bsb["data"].(map[string]any)["id"].(string)
	_, tb := a.do("POST", "/bases/"+baseID+"/tables", map[string]any{"name": "T"})
	tableID := tb["data"].(map[string]any)["table"].(map[string]any)["id"].(string)
	a.do("POST", "/tables/"+tableID+"/records", map[string]any{"data": map[string]any{}})

	evRun := pollRun(t, a, evAuto)
	if evRun["status"] != "success" {
		t.Fatalf("event automation run = %v (%v)", evRun["status"], evRun["error"])
	}

	// MEMBER may list but not create automations.
	if resp, _ := b.do("GET", "/automations", nil); resp.StatusCode != 200 {
		t.Fatalf("member list automations: %d", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/automations",
		map[string]any{"name": "nope", "trigger_type": "webhook"}); resp.StatusCode != 403 {
		t.Fatalf("member create automation want 403, got %d", resp.StatusCode)
	}
}
