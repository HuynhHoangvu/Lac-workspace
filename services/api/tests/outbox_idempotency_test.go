package tests

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

// postWithKey sends a POST with an Idempotency-Key header, reusing the client's session.
func postWithKey(c *client, path, key string, body any) (*http.Response, map[string]any) {
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest("POST", c.base+"/api/v1"+path, strings.NewReader(string(b)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", key)
	if c.ws != "" {
		req.Header.Set("X-Workspace-Id", c.ws)
	}
	resp, err := (&http.Client{Jar: c.jar}).Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var out map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp, out
}

func TestIntegrationIdempotentSend(t *testing.T) {
	srv, spy, _ := setup(t)
	a, _, _, _, bobID := seedWorkspace(t, srv, spy)
	_, body := a.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID})
	cid := body["data"].(map[string]any)["id"].(string)

	// Same client_id twice: one message, same id.
	_, m1 := a.do("POST", "/conversations/"+cid+"/messages", map[string]any{"content": "x", "client_id": "c-1"})
	_, m2 := a.do("POST", "/conversations/"+cid+"/messages", map[string]any{"content": "x", "client_id": "c-1"})
	id1, id2 := m1["data"].(map[string]any)["id"], m2["data"].(map[string]any)["id"]
	if id1 == nil || id1 != id2 {
		t.Fatalf("client_id retry created a second message: %v vs %v", id1, id2)
	}

	// Same Idempotency-Key twice: the second answer is a replay of the first.
	r1, k1 := postWithKey(a, "/conversations/"+cid+"/messages", "k-1", map[string]any{"content": "y"})
	r2, k2 := postWithKey(a, "/conversations/"+cid+"/messages", "k-1", map[string]any{"content": "y"})
	if r1.StatusCode != 201 || r2.StatusCode != 201 || r2.Header.Get("Idempotent-Replay") != "true" {
		t.Fatalf("replay: %d %d replay=%q", r1.StatusCode, r2.StatusCode, r2.Header.Get("Idempotent-Replay"))
	}
	if k1["data"].(map[string]any)["id"] != k2["data"].(map[string]any)["id"] {
		t.Fatal("replayed response has a different message id")
	}

	_, list := a.do("GET", "/conversations/"+cid+"/messages", nil)
	if n := len(list["data"].([]any)); n != 2 {
		t.Fatalf("messages = %d, want 2 (one per distinct send)", n)
	}
}

func TestIntegrationOutbox(t *testing.T) {
	srv, spy, pool := setup(t)
	a, _, _, _, bobID := seedWorkspace(t, srv, spy)
	ctx := context.Background()
	count := func(where string) int {
		var n int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM outbox_events `+where).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	waitFor := func(what string, d time.Duration, ok func() bool) {
		t.Helper()
		for end := time.Now().Add(d); time.Now().Before(end); time.Sleep(200 * time.Millisecond) {
			if ok() {
				return
			}
		}
		t.Fatalf("timeout waiting for %s", what)
	}

	// A normal send leaves no outbox row behind once handlers finished.
	_, body := a.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID})
	cid := body["data"].(map[string]any)["id"].(string)
	a.do("POST", "/conversations/"+cid+"/messages", map[string]any{"content": "hello"})
	waitFor("outbox drained after send", 5*time.Second, func() bool { return count("") == 0 })

	// A row left by a crashed process is picked up by the sweeper and removed.
	_, err := pool.Exec(ctx, `INSERT INTO outbox_events (id, event, next_attempt_at)
		VALUES ('evt_crash', '{"id":"evt_crash","type":"noop.test","tenant_id":""}', now() - interval '1 second')`)
	if err != nil {
		t.Fatal(err)
	}
	waitFor("sweeper re-dispatch", 25*time.Second, func() bool { return count("WHERE id = 'evt_crash'") == 0 })
}

func TestIntegrationMetricsEndpoint(t *testing.T) {
	t.Setenv("METRICS_TOKEN", "m-token")
	srv, _, _ := setup(t)
	get := func(auth string) (int, string) {
		req, _ := http.NewRequest("GET", srv.URL+"/metrics", nil)
		if auth != "" {
			req.Header.Set("Authorization", auth)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(b)
	}
	if code, _ := get(""); code != 401 {
		t.Fatalf("no token: %d, want 401", code)
	}
	health, err := http.Get(srv.URL + "/health") // generate one observation
	if err != nil {
		t.Fatal(err)
	}
	_ = health.Body.Close()
	code, body := get("Bearer m-token")
	if code != 200 || !strings.Contains(body, `http_request_duration_seconds_count{method="GET",route="/health"`) ||
		!strings.Contains(body, "webhook_deliveries_pending") {
		t.Fatalf("metrics: %d\n%.400s", code, body)
	}
}
