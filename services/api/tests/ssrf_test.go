package tests

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/lark-platform/api/shared/safehttp"
)

// Invariant: a user-supplied webhook URL cannot make the server call its own network. The receiver
// here stands for an internal service (loopback in the test; the metadata endpoint or a
// *.railway.internal host in production).
func TestIntegrationWebhookCannotReachInternalNetwork(t *testing.T) {
	var hits atomic.Int32
	internal := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hits.Add(1) }))
	defer internal.Close()

	srv, spy, _ := setup(t)
	t.Setenv(safehttp.AllowPrivateEnv, "") // after setup(): the guard is ON for this test
	a, _, _, _, bobID := seedWorkspace(t, srv, spy)
	resp, body := a.do("POST", "/integrations/webhooks", map[string]any{"url": internal.URL, "event_types": []string{"message.created"}})
	if resp.StatusCode/100 != 2 {
		t.Fatalf("create webhook: %d %#v", resp.StatusCode, body)
	}
	_, body = a.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID})
	conv := dataMap(body)["id"].(string)
	a.do("POST", "/conversations/"+conv+"/messages", map[string]any{"content": "kích hoạt webhook"})
	time.Sleep(1500 * time.Millisecond) // the dispatcher polls
	if n := hits.Load(); n != 0 {
		t.Fatalf("SSRF: the server called an internal address %d time(s)", n)
	}
}
