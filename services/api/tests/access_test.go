package tests

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// join registers a new person and brings them into a's workspace with the given role.
func join(t *testing.T, srv *httptest.Server, spy *mailSpy, a *client, wsID, email, role string) (*client, string) {
	t.Helper()
	c := newClient(t, srv.URL)
	registerAndLogin(t, c, email, strings.Split(email, "@")[0])
	if resp, body := a.do("POST", "/workspaces/"+wsID+"/invitations", map[string]any{"email": email, "role": role}); resp.StatusCode != 201 {
		t.Fatalf("invite %s: %d %#v", email, resp.StatusCode, body)
	}
	token := tokenRe.FindStringSubmatch(spy.last.Body)[1]
	if resp, _ := c.do("POST", "/invitations/"+token+"/accept", nil); resp.StatusCode != 200 {
		t.Fatalf("accept %s: %d", email, resp.StatusCode)
	}
	c.ws = wsID
	_, me := c.do("GET", "/me", nil)
	return c, dataMap(me)["id"].(string)
}

func upload(t *testing.T, c *client, name string, extra map[string]any) string {
	t.Helper()
	in := map[string]any{"filename": name, "content_type": "text/plain", "size_bytes": 5}
	for k, v := range extra {
		in[k] = v
	}
	resp, body := c.do("POST", "/files", in)
	if resp.StatusCode != 201 {
		t.Fatalf("upload %s: %d %#v", name, resp.StatusCode, body)
	}
	id := dataMap(body)["file"].(map[string]any)["id"].(string)
	if resp, _ := c.do("POST", "/files/"+id+"/confirm", map[string]any{"size_bytes": 5}); resp.StatusCode != 200 {
		t.Fatalf("confirm %s: %d", name, resp.StatusCode)
	}
	return id
}

func want(t *testing.T, c *client, code int, method, path string, body any) map[string]any {
	t.Helper()
	resp, out := c.do(method, path, body)
	if resp.StatusCode != code {
		t.Errorf("%s %s = %d, want %d (%v)", method, path, resp.StatusCode, code, out["error"])
	}
	return out
}

func inDrive(c *client, query, id string) bool {
	_, body := c.do("GET", "/files/drive"+query, nil)
	for _, f := range dataMap(body)["files"].([]any) {
		if f.(map[string]any)["id"] == id {
			return true
		}
	}
	return false
}

// A file is exactly as private as the thing it is attached to (DESIGN_REVIEW C3).
func TestIntegrationFileAccessFollowsItsObject(t *testing.T) {
	srv, spy, pool := setup(t)
	owner, bob, wsID, _, bobID := seedWorkspace(t, srv, spy)
	carol, carolID := join(t, srv, spy, owner, wsID, "carol@chat.io", "MEMBER")
	dan, _ := join(t, srv, spy, owner, wsID, "dan@chat.io", "MEMBER")

	secret := upload(t, bob, "luong.txt", nil)
	want(t, carol, 404, "GET", "/files/"+secret, nil) // not attached yet: uploader only

	dm := dataMap(want(t, bob, 201, "POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": carolID}))["id"].(string)
	want(t, bob, 201, "POST", "/conversations/"+dm+"/messages", map[string]any{"content": "xem nhé", "file_ids": []string{secret}})

	want(t, carol, 200, "GET", "/files/"+secret, nil)
	for who, c := range map[string]*client{"colleague": dan, "workspace owner": owner} {
		if inDrive(c, "", secret) || inDrive(c, "?q=luong", secret) {
			t.Errorf("%s sees a private attachment in Drive", who)
		}
		want(t, c, 404, "GET", "/files/"+secret, nil)
		want(t, c, 404, "PATCH", "/files/"+secret, map[string]any{"filename": "x"})
		want(t, c, 404, "DELETE", "/files/"+secret, nil)
	}
	want(t, carol, 403, "DELETE", "/files/"+secret, nil) // may read, did not upload

	// Attaching a file you cannot open must not become a way to open it.
	dm2 := dataMap(want(t, dan, 201, "POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": bobID}))["id"].(string)
	want(t, dan, 400, "POST", "/conversations/"+dm2+"/messages", map[string]any{"content": "x", "file_ids": []string{secret}})
	want(t, dan, 422, "POST", "/email/messages", map[string]any{
		"recipients": []map[string]any{{"email": "dan@chat.io"}}, "subject": "x", "attachments": []map[string]any{{"id": secret, "name": "x"}}})
	want(t, dan, 422, "POST", "/archives", map[string]any{"title": "x", "category": "hop_dong", "file_id": secret})
	prj := dataMap(want(t, dan, 201, "POST", "/meegle/projects", map[string]any{"name": "P", "key": "P"}))["id"].(string)
	task := dataMap(want(t, dan, 201, "POST", "/meegle/projects/"+prj+"/tasks", map[string]any{"title": "T"}))["id"].(string)
	want(t, dan, 404, "PATCH", "/meegle/tasks/"+task, map[string]any{"attachments": []string{secret}})
	want(t, dan, 404, "GET", "/files/"+secret, nil)

	// Mail: sender and recipients.
	mailed := upload(t, bob, "thu.txt", nil)
	want(t, bob, 200, "POST", "/email/messages", map[string]any{
		"recipients": []map[string]any{{"email": "Carol@chat.io"}}, "subject": "x", "attachments": []map[string]any{{"id": mailed, "name": "x"}}})
	want(t, carol, 200, "GET", "/files/"+mailed, nil)
	want(t, dan, 404, "GET", "/files/"+mailed, nil)

	// A confidential record, and an attendance photo: admins only.
	rec := upload(t, owner, "mat.txt", nil)
	want(t, owner, 200, "POST", "/archives", map[string]any{"title": "Mật", "category": "hop_dong", "security_level": "confidential", "file_id": rec})
	want(t, dan, 404, "GET", "/files/"+rec, nil)
	shared := upload(t, owner, "chung.txt", nil)
	want(t, owner, 200, "POST", "/archives", map[string]any{"title": "Chung", "category": "hop_dong", "file_id": shared})
	want(t, dan, 200, "GET", "/files/"+shared, nil)
	selfie := upload(t, bob, "mat.jpg", nil)
	if _, err := pool.Exec(context.Background(), `INSERT INTO attendance_records (id, tenant_id, user_id, kind, lat, lng, accuracy_m, inside_zone, photo_file_id, reason, status)
		VALUES ('att1', $1, $2, 'in', 10, 106, 5, false, $3, 'x', 'pending')`, wsID, bobID, selfie); err != nil {
		t.Fatal(err)
	}
	want(t, dan, 404, "GET", "/files/"+selfie, nil)
	want(t, owner, 200, "GET", "/files/"+selfie, nil)

	// Drive files stay shared, and only their uploader or an admin changes them.
	pub := upload(t, bob, "quy-dinh.txt", map[string]any{"drive": true})
	if !inDrive(dan, "", pub) {
		t.Error("a Drive file must be listed for colleagues")
	}
	want(t, dan, 200, "GET", "/files/"+pub, nil)
	want(t, dan, 403, "DELETE", "/files/"+pub, nil)
	want(t, dan, 403, "PATCH", "/files/"+pub, map[string]any{"filename": "x"})

	// Deleting a folder must not take other people's files with it.
	folder := dataMap(want(t, bob, 201, "POST", "/files/folders", map[string]any{"name": "F"}))["id"].(string)
	inner := upload(t, dan, "cua-dan.txt", map[string]any{"folder_id": folder})
	if !inDrive(bob, "?folder_id="+folder, inner) {
		t.Error("a file uploaded into a folder must be listed there")
	}
	want(t, dan, 403, "DELETE", "/files/folders/"+folder, nil)
	want(t, bob, 403, "DELETE", "/files/folders/"+folder, nil)
	want(t, owner, 204, "DELETE", "/files/folders/"+folder, nil)
	want(t, bob, 204, "DELETE", "/files/"+pub, nil)
}

// A guest takes part where invited and changes nothing else (DESIGN_REVIEW C1).
func TestIntegrationGuestCannotChangeData(t *testing.T) {
	srv, spy, _ := setup(t)
	owner, _, wsID, _, _ := seedWorkspace(t, srv, spy)
	guest, guestID := join(t, srv, spy, owner, wsID, "guest@chat.io", "GUEST")

	for _, r := range [][2]string{
		{"POST", "/files/folders"}, {"DELETE", "/files/x"}, {"DELETE", "/files/folders/x"},
		{"POST", "/minutes"}, {"DELETE", "/minutes/x"}, {"POST", "/slides/decks"}, {"DELETE", "/slides/decks/x"},
		{"POST", "/meegle/projects"}, {"DELETE", "/meegle/projects/x"}, {"DELETE", "/meegle/tasks/x"},
		{"DELETE", "/webinars/webinars/x"}, {"DELETE", "/rooms/rooms/x"}, {"POST", "/rooms/rooms/x/bookings"},
		{"POST", "/okr/objectives"}, {"DELETE", "/okr/objectives/x"}, {"POST", "/email/messages"},
		{"POST", "/calendar/events"}, {"DELETE", "/calendar/events/x"}, {"POST", "/meetings"},
		{"POST", "/attendance/clock"}, {"POST", "/approval/requests"}, {"POST", "/conversations"}, {"POST", "/documents"},
	} {
		want(t, guest, 403, r[0], r[1], map[string]any{})
	}
	resp, _ := guest.do("POST", "/files", map[string]any{"filename": "a", "size_bytes": 1, "drive": true})
	if resp.StatusCode != 403 {
		t.Errorf("guest upload to Drive = %d, want 403", resp.StatusCode)
	}

	// What they were invited to still works.
	dm := dataMap(want(t, owner, 201, "POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": guestID}))["id"].(string)
	file := upload(t, guest, "bao-gia.txt", nil)
	want(t, guest, 201, "POST", "/conversations/"+dm+"/messages", map[string]any{"content": "chào", "file_ids": []string{file}})
	want(t, guest, 204, "POST", "/notifications/read-all", nil)
}

// Ordinary members do not change or delete each other's work.
func TestIntegrationMembersCannotChangeOthersWork(t *testing.T) {
	srv, spy, _ := setup(t)
	owner, bob, wsID, _, _ := seedWorkspace(t, srv, spy)
	dan, _ := join(t, srv, spy, owner, wsID, "dan@chat.io", "MEMBER")
	mk := func(c *client, path string, in map[string]any) string {
		resp, body := c.do("POST", path, in)
		if resp.StatusCode/100 != 2 {
			t.Fatalf("create %s: %d %#v", path, resp.StatusCode, body)
		}
		return dataMap(body)["id"].(string)
	}

	cycle := mk(owner, "/okr/cycles", map[string]any{"title": "Q1", "start_date": "2026-01-01", "end_date": "2026-03-31"})
	obj := mk(bob, "/okr/objectives", map[string]any{"cycle_id": cycle, "title": "O", "level": "individual"})
	kr := mk(bob, "/okr/key-results", map[string]any{"objective_id": obj, "title": "K", "type": "number", "target_value": 10})
	minute := mk(bob, "/minutes", map[string]any{"title": "M"})
	deck := mk(bob, "/slides/decks", map[string]any{"title": "D"})
	prj := mk(bob, "/meegle/projects", map[string]any{"name": "P", "key": "P"})
	task := mk(bob, "/meegle/projects/"+prj+"/tasks", map[string]any{"title": "T"})
	webinar := mk(bob, "/webinars/webinars", map[string]any{"title": "W"})
	question := mk(dan, "/webinars/webinars/"+webinar+"/qa", map[string]any{"question": "?"})
	room := mk(owner, "/rooms/rooms", map[string]any{"name": "R"})
	booking := mk(bob, "/rooms/rooms/"+room+"/bookings", map[string]any{"title": "B"})
	record := mk(bob, "/archives", map[string]any{"title": "HĐ", "category": "hop_dong"})

	checkin := map[string]any{"new_value": 5, "confidence": 8}
	steps := []struct {
		method, path string
		in           any
	}{
		{"PATCH", "/okr/objectives/" + obj, map[string]any{"title": "x"}},
		{"POST", "/okr/key-results", map[string]any{"objective_id": obj, "title": "K2", "type": "number"}},
		{"POST", "/okr/key-results/" + kr + "/checkins", checkin},
		{"PATCH", "/okr/key-results/" + kr, map[string]any{"title": "x"}},
		{"PATCH", "/minutes/" + minute, map[string]any{"title": "x"}},
		{"PATCH", "/meegle/projects/" + prj, map[string]any{"name": "x"}},
		{"POST", "/webinars/webinars/" + webinar + "/status", map[string]any{"status": "live"}},
		{"POST", "/webinars/webinars/qa/" + question + "/answer", map[string]any{"answer": "x"}},
		{"POST", "/archives/" + record + "/sign", nil},
		{"DELETE", "/okr/key-results/" + kr, nil},
		{"DELETE", "/okr/objectives/" + obj, nil},
		{"DELETE", "/minutes/" + minute, nil},
		{"DELETE", "/slides/decks/" + deck, nil},
		{"DELETE", "/meegle/tasks/" + task, nil},
		{"DELETE", "/meegle/projects/" + prj, nil},
		{"DELETE", "/webinars/webinars/" + webinar, nil},
		{"DELETE", "/rooms/rooms/bookings/" + booking, nil},
	}
	for _, s := range steps {
		want(t, dan, 403, s.method, s.path, s.in)
	}
	want(t, dan, 403, "POST", "/rooms/rooms", map[string]any{"name": "x"})
	want(t, dan, 403, "DELETE", "/rooms/rooms/"+room, nil)
	// The owner of each object can, in the same order.
	for _, s := range steps {
		if resp, body := bob.do(s.method, s.path, s.in); resp.StatusCode/100 != 2 {
			t.Errorf("owner %s %s = %d (%v)", s.method, s.path, resp.StatusCode, body["error"])
		}
	}
}

// Removing someone ends what they already have open (DESIGN_REVIEW C2).
func TestIntegrationRemovedMemberLosesLiveAccess(t *testing.T) {
	srv, spy, _ := setup(t)
	owner, bob, wsID, _, bobID := seedWorkspace(t, srv, spy)

	doc := dataMap(want(t, owner, 201, "POST", "/documents", map[string]any{"title": "D"}))["id"].(string)
	tok := dataMap(want(t, bob, 200, "POST", "/documents/"+doc+"/collab-token", nil))["token"].(string)
	if c := dataMap(want(t, bob, 200, "POST", "/internal/collab/verify", map[string]any{"token": tok})); c["can_write"] != true {
		t.Fatalf("member should write: %#v", c)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http")+"/api/v1/ws?workspace="+wsID,
		&websocket.DialOptions{HTTPClient: &http.Client{Jar: bob.jar}})
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer func() { _ = ws.CloseNow() }()

	// A role change reaches an open document as well.
	want(t, owner, 204, "PATCH", "/workspaces/"+wsID+"/members/"+bobID, map[string]any{"role": "GUEST"})
	if c := dataMap(want(t, bob, 200, "POST", "/internal/collab/verify", map[string]any{"token": tok})); c["can_write"] != false {
		t.Errorf("guest must be read-only: %#v", c)
	}

	want(t, owner, 204, "DELETE", "/workspaces/"+wsID+"/members/"+bobID, nil)
	want(t, bob, 404, "POST", "/internal/collab/verify", map[string]any{"token": tok})
	want(t, bob, 404, "GET", "/internal/collab/doc?token="+tok, nil)
	if _, _, err := ws.Read(ctx); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Errorf("socket of a removed member: %v, want policy violation close", err)
	}
}

// The browser asks permission before a PUT; document search text and automation steps depend on it
// (DESIGN_REVIEW H1).
func TestIntegrationCORSAllowsPut(t *testing.T) {
	srv, _, _ := setup(t)
	req, _ := http.NewRequest("OPTIONS", srv.URL+"/api/v1/documents/x/content", nil)
	req.Header.Set("Origin", "http://web.test")
	req.Header.Set("Access-Control-Request-Method", "PUT")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if got := resp.Header.Get("Access-Control-Allow-Methods"); got != "PUT" {
		t.Fatalf("Allow-Methods = %q, want PUT", got)
	}
}
