package tests

import (
	"context"
	"sync"
	"testing"
	"time"
)

// race fires n identical requests at once and returns how many got a 2xx.
func race(t *testing.T, n int, c *client, method, path string, body any) int {
	t.Helper()
	var wg sync.WaitGroup
	ok := make(chan int, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			cc := newClient(t, c.base)
			cc.jar, cc.ws = c.jar, c.ws
			if resp, _ := cc.do(method, path, body); resp.StatusCode/100 == 2 {
				ok <- 1
			}
		}()
	}
	wg.Wait()
	close(ok)
	n2 := 0
	for range ok {
		n2++
	}
	return n2
}

// Invariant: a user's clock records alternate in/out; concurrent "in" requests must not both land.
func TestIntegrationAttendanceConcurrentClockIn(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy)
	const lat, lng = 10.7769, 106.7009
	a.do("POST", "/attendance/zones", map[string]any{"name": "VP", "lat": lat, "lng": lng, "radius_m": 100})
	in := map[string]any{"kind": "in", "lat": lat, "lng": lng, "accuracy_m": 10}
	if n := race(t, 8, b, "POST", "/attendance/clock", in); n != 1 {
		t.Fatalf("%d concurrent clock-ins succeeded, want exactly 1", n)
	}
	_, body := b.do("GET", "/attendance/today", nil)
	recs := dataMap(body)["records"].([]any)
	if len(recs) != 1 {
		t.Fatalf("%d records stored for one clock-in, want 1", len(recs))
	}
}

// Invariant: with allow_multiple=false a user has at most one response, even under double-submit.
func TestIntegrationFormsSingleResponseUnderRace(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy)
	resp, body := a.do("POST", "/forms", map[string]any{
		"title": "Khảo sát", "status": "published",
		"schema":   []map[string]any{{"id": "q1", "label": "Tên", "type": "text", "required": true}},
		"settings": map[string]any{"allow_multiple": false},
	})
	if resp.StatusCode != 200 && resp.StatusCode != 201 {
		t.Fatalf("create form: %d %#v", resp.StatusCode, body)
	}
	form := dataMap(body)["id"].(string)
	if n := race(t, 8, b, "POST", "/forms/"+form+"/responses", map[string]any{"answers": map[string]any{"q1": "x"}}); n != 1 {
		t.Fatalf("%d concurrent submissions accepted, want exactly 1", n)
	}
}

// Invariant: stored answers conform to the form schema (known fields, valid choice, bounded size).
func TestIntegrationFormsAnswersConformToSchema(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy)
	_, body := a.do("POST", "/forms", map[string]any{
		"title": "Chọn", "status": "published",
		"schema": []map[string]any{
			{"id": "q1", "label": "Màu", "type": "single_choice", "required": true, "options": []string{"đỏ", "xanh"}},
			{"id": "n1", "label": "Tuổi", "type": "number"},
		},
		"settings": map[string]any{"allow_multiple": true},
	})
	form := dataMap(body)["id"].(string)
	post := func(ans map[string]any) int {
		resp, _ := b.do("POST", "/forms/"+form+"/responses", map[string]any{"answers": ans})
		return resp.StatusCode
	}
	if st := post(map[string]any{"q1": "đỏ"}); st/100 != 2 {
		t.Fatalf("valid answer rejected: %d", st)
	}
	for name, ans := range map[string]map[string]any{
		"option not in list": {"q1": "tím"},
		"unknown field":      {"q1": "đỏ", "ghost": "x"},
		"number not numeric": {"q1": "đỏ", "n1": "abc"},
		"huge value":         {"q1": "đỏ", "n1": 1, "pad": string(make([]byte, 200000))},
	} {
		if st := post(ans); st/100 == 2 {
			t.Errorf("non-conforming answers accepted (%s): %d", name, st)
		}
	}
}

// Invariant: request bodies are bounded (several handlers read r.Body with no limit of their own).
func TestIntegrationRequestBodyIsBounded(t *testing.T) {
	srv, spy, _ := setup(t)
	a, _, _, _, _ := seedWorkspace(t, srv, spy)
	huge := string(make([]byte, 6<<20))
	for _, p := range []string{"/rooms/rooms", "/email/messages", "/webinars/webinars"} {
		resp, _ := a.do("POST", p, map[string]any{"name": huge, "title": huge, "subject": huge, "body": huge})
		if resp.StatusCode/100 == 2 {
			t.Errorf("POST %s with a 6 MB body was accepted: %d", p, resp.StatusCode)
		}
	}
}

// Invariant: a conversation's read marker is a message of that conversation.
func TestIntegrationChatReadMarkerMustBeRealMessage(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, bobID := seedWorkspace(t, srv, spy)
	_, body := a.do("POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID})
	conv := dataMap(body)["id"].(string)
	_, body = a.do("POST", "/conversations/"+conv+"/messages", map[string]any{"content": "hi"})
	msg := dataMap(body)["id"].(string)
	if resp, _ := b.do("POST", "/conversations/"+conv+"/read", map[string]any{"message_id": "zzzzzzzzzzzzzzzzzzzzzzzzzz"}); resp.StatusCode/100 == 2 {
		t.Fatalf("a made-up message id was accepted as read marker: %d", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/conversations/"+conv+"/read", map[string]any{"message_id": msg}); resp.StatusCode/100 != 2 {
		t.Fatalf("real message id rejected: %d", resp.StatusCode)
	}
}

// Invariants: a file is "ready" only if its object exists, size_bytes is what storage reports (not
// what the client claims: it feeds quota/billing), and only the uploader can confirm it.
func TestIntegrationFilesConfirmTrustsStorageNotClient(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy)
	pend := func(name string) string {
		resp, body := a.do("POST", "/files", map[string]any{"filename": name, "content_type": "text/plain", "size_bytes": 5})
		if resp.StatusCode/100 != 2 {
			t.Fatalf("create pending upload: %d %#v", resp.StatusCode, body)
		}
		return dataMap(body)["file"].(map[string]any)["id"].(string)
	}
	ghost := pend("missing-upload.bin")
	if resp, _ := a.do("POST", "/files/"+ghost+"/confirm", map[string]any{"size_bytes": 5}); resp.StatusCode != 409 {
		t.Fatalf("confirm of a never-uploaded file: %d, want 409", resp.StatusCode)
	}
	real := pend("real.txt")
	if resp, _ := b.do("POST", "/files/"+real+"/confirm", map[string]any{"size_bytes": 5}); resp.StatusCode != 404 {
		t.Fatalf("confirm by a non-owner: %d, want 404", resp.StatusCode)
	}
	resp, body := a.do("POST", "/files/"+real+"/confirm", map[string]any{"size_bytes": 1})
	if resp.StatusCode/100 != 2 {
		t.Fatalf("confirm: %d %#v", resp.StatusCode, body)
	}
	if got := dataMap(body)["size_bytes"].(float64); got != 2048 {
		t.Fatalf("size_bytes = %v: the client's claim (1) must be replaced by the stored size (2048)", got)
	}
}

// Invariant: an email is visible only to its sender and its recipients, never to the rest of the workspace.
func TestIntegrationEmailIsPrivateToParticipants(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, bob, _, _, _ := seedWorkspace(t, srv, spy) // alice sends to nobody in particular
	carol, _ := addMember(t, srv, spy, alice, "carol@chat.io", "Carol")

	resp, body := alice.do("POST", "/email/messages", map[string]any{
		"recipients": []map[string]any{{"email": "carol@chat.io", "name": "Carol"}},
		"subject":    "Lương Q4 (mật)", "body_text": "Con số nhạy cảm", "body_html": "<p>Con số nhạy cảm</p>",
	})
	if resp.StatusCode/100 != 2 {
		t.Fatalf("send: %d %#v", resp.StatusCode, body)
	}
	id := dataMap(body)["id"].(string)

	seen := func(c *client, folder string) bool {
		_, b := c.do("GET", "/email/messages?folder="+folder, nil)
		for _, raw := range dataList(b) {
			if raw.(map[string]any)["id"] == id {
				return true
			}
		}
		return false
	}
	if seen(bob, "inbox") || seen(bob, "sent") {
		t.Error("an uninvolved member can list someone else's email")
	}
	if resp, _ := bob.do("GET", "/email/messages/"+id, nil); resp.StatusCode == 200 {
		t.Error("an uninvolved member can open someone else's email")
	}
	if resp, _ := bob.do("DELETE", "/email/messages/"+id, nil); resp.StatusCode/100 == 2 {
		t.Error("an uninvolved member can delete someone else's email")
	}
	if !seen(alice, "sent") {
		t.Error("the sender lost sight of her own email")
	}
	if !seen(carol, "inbox") {
		t.Error("a recipient cannot see an email addressed to her")
	}
	// A draft is private to its author even when it already names recipients.
	_, body = alice.do("POST", "/email/messages", map[string]any{
		"recipients": []map[string]any{{"email": "carol@chat.io", "name": "Carol"}}, "subject": "Nháp", "is_draft": true,
	})
	draft := dataMap(body)["id"].(string)
	if resp, _ := carol.do("GET", "/email/messages/"+draft, nil); resp.StatusCode == 200 {
		t.Error("a recipient can read the author's unsent draft")
	}
}

// Invariant: records attributed to a user carry that user's real name, and mail is sent from the
// sender's own address. (Six modules once looked up a column that does not exist and silently fell
// back to "Người dùng" / user@lacplatform.com.)
func TestIntegrationRecordsCarryTheRealUserIdentity(t *testing.T) {
	srv, spy, _ := setup(t)
	a, _, _, _, _ := seedWorkspace(t, srv, spy)

	_, body := a.do("POST", "/email/messages", map[string]any{"recipients": []map[string]any{{"email": "x@y.io"}}, "subject": "s"})
	m := dataMap(body)
	if m["sender_email"] != "alice@chat.io" || m["sender_name"] != "Alice" {
		t.Errorf("email sender = %v / %v, want alice@chat.io / Alice", m["sender_email"], m["sender_name"])
	}
	_, body = a.do("POST", "/rooms/rooms", map[string]any{"name": "P"})
	room := dataMap(body)["id"].(string)
	at := time.Now().Add(96 * time.Hour)
	_, body = a.do("POST", "/rooms/rooms/"+room+"/bookings", map[string]any{"title": "t", "start_time": at, "end_time": at.Add(time.Hour)})
	if n := dataMap(body)["user_name"]; n != "Alice" {
		t.Errorf("room booking user_name = %v, want Alice", n)
	}
}

// Invariant: search shows exactly the documents the caller may open. A document the caller is
// explicitly denied must not appear in search (its text snippet would leak), and the search result
// is what an AI assistant is built on.
func TestIntegrationDocsSearchHonoursExplicitDeny(t *testing.T) {
	srv, spy, pool := setup(t)
	alice, bob, ws, _, bobID := seedWorkspace(t, srv, spy)
	_, body := alice.do("POST", "/documents", map[string]any{"title": "Kế hoạch lương", "visibility": "workspace"})
	doc := dataMap(body)["id"].(string)
	alice.do("PUT", "/documents/"+doc+"/content", map[string]any{"text": "luongbimat quy lương thưởng quý bốn"})

	search := func(c *client) int {
		_, b := c.do("GET", "/search?q=luongbimat", nil)
		return len(dataList(b))
	}
	if search(bob) != 1 {
		t.Fatalf("bob should find a workspace document before any deny")
	}
	if _, err := pool.Exec(context.Background(), `INSERT INTO resource_permissions
		(id, tenant_id, subject_type, subject_id, resource_type, resource_id, action, effect)
		VALUES ('deny1', $1, 'user', $2, 'document', $3, 'read', 'deny')`, ws, bobID, doc); err != nil {
		t.Fatal(err)
	}
	if resp, _ := bob.do("GET", "/documents/"+doc, nil); resp.StatusCode != 404 {
		t.Fatalf("a denied user can open the document: %d", resp.StatusCode)
	}
	if n := search(bob); n != 0 {
		t.Fatalf("a denied user still finds the document through search (%d hits)", n)
	}
	if search(alice) != 1 {
		t.Fatal("the owner lost sight of her own document")
	}
}

// Invariant: a stored link is http(s) only; clients render recording_url as a clickable link.
func TestIntegrationMinutesRecordingURLMustBeHTTP(t *testing.T) {
	srv, spy, _ := setup(t)
	a, _, _, _, _ := seedWorkspace(t, srv, spy)
	for _, bad := range []string{"javascript:alert(1)", "data:text/html,<script>1</script>", "JaVaScRiPt:x"} {
		if resp, _ := a.do("POST", "/minutes", map[string]any{"title": "Họp", "recording_url": bad}); resp.StatusCode/100 == 2 {
			t.Errorf("recording_url %q was accepted", bad)
		}
	}
	if resp, body := a.do("POST", "/minutes", map[string]any{"title": "Họp", "recording_url": "https://example.com/rec.mp4"}); resp.StatusCode/100 != 2 {
		t.Errorf("a normal https link was rejected: %d %#v", resp.StatusCode, body)
	}
}
