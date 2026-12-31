package tests

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// Heads reach only their own people, the company is for admins and HR, opening counts as read,
// the sender sees who is missing and can remind once, and an open app hears about it at once.
func TestIntegrationAnnouncements(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, bob, ws, _, bobID := seedWorkspace(t, srv, spy)
	head, headID := addMember(t, srv, spy, alice, "head@ann.io", "Head")
	emp, empID := addMember(t, srv, spy, alice, "emp@ann.io", "Emp")

	dept := dataMap(want(t, alice, 201, "POST", "/workspaces/"+ws+"/departments", map[string]any{"name": "Kho"}))["id"].(string)
	for _, u := range []string{headID, empID} {
		want(t, alice, 204, "POST", "/workspaces/"+ws+"/departments/"+dept+"/members", map[string]any{"user_id": u})
	}
	want(t, alice, 204, "PUT", "/workspaces/"+ws+"/departments/"+dept+"/members/"+headID+"/role", map[string]any{"role": "HEAD"})

	send := func(c *client, code int, body map[string]any) map[string]any {
		out := want(t, c, code, "POST", "/notifications/announcements", body)
		if code != 201 {
			return nil
		}
		return dataMap(out)
	}
	send(emp, 403, map[string]any{"title": "x", "scope": "departments", "dept_ids": []string{dept}})
	send(head, 403, map[string]any{"title": "x", "scope": "company"})
	send(head, 403, map[string]any{"title": "x", "scope": "people", "user_ids": []string{bobID}})
	if a := send(head, 201, map[string]any{"title": "Kiểm kho", "scope": "departments", "dept_ids": []string{dept}}); a["total"] != float64(1) {
		t.Fatalf("department announcement reached %v people, want only Emp", a["total"])
	}

	// Bob has the app open: the bell must hear about the announcement without polling.
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	sock, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http")+"/api/v1/ws?workspace="+ws,
		&websocket.DialOptions{HTTPClient: &http.Client{Jar: bob.jar}})
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer func() { _ = sock.CloseNow() }()
	deadline := time.Now().Add(5 * time.Second)
	for {
		online := dataMap(want(t, alice, 200, "GET", "/presence", nil))["online"]
		if list, _ := online.([]any); slices.Contains(list, any(bobID)) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("bob not shown online: %v", online)
		}
		time.Sleep(100 * time.Millisecond)
	}

	a := send(alice, 201, map[string]any{"title": "Nghỉ lễ", "body": "Cả công ty nghỉ 2/9", "scope": "company", "require_ack": true})
	annID := a["id"].(string)
	if a["total"] != float64(3) {
		t.Fatalf("company announcement reached %v, want 3", a["total"])
	}
	for {
		_, frame, err := sock.Read(ctx)
		if err != nil {
			t.Fatalf("no live bell update: %v", err)
		}
		if strings.Contains(string(frame), `"notification.new"`) {
			break
		}
	}

	// The bell entry opens the announcement.
	var link string
	for _, n := range dataList(want(t, emp, 200, "GET", "/notifications", nil)) {
		if d, _ := n.(map[string]any)["data"].(map[string]any); d != nil && strings.Contains(d["link"].(string), annID) {
			link = d["link"].(string)
		}
	}
	if link != "/announcements?id="+annID {
		t.Fatalf("bell link %q", link)
	}
	if n := len(dataList(want(t, emp, 200, "GET", "/notifications/announcements", nil))); n != 2 {
		t.Fatalf("emp inbox has %d, want 2", n)
	}
	want(t, emp, 200, "GET", "/notifications/announcements/"+annID, nil)
	want(t, emp, 204, "POST", "/notifications/announcements/"+annID+"/ack", nil)
	headAnn := dataList(want(t, head, 200, "GET", "/notifications/announcements?box=sent", nil))[0].(map[string]any)["id"].(string)
	want(t, bob, 404, "GET", "/notifications/announcements/"+headAnn, nil)

	full := dataMap(want(t, alice, 200, "GET", "/notifications/announcements/"+annID, nil))
	if full["read_count"] != float64(1) || full["ack_count"] != float64(1) || len(full["recipients"].([]any)) != 3 {
		t.Fatalf("sender view %#v", full)
	}
	if r := dataMap(want(t, emp, 200, "GET", "/notifications/announcements/"+annID, nil)); r["recipients"] != nil {
		t.Fatal("a recipient sees who else has read")
	}

	want(t, head, 409, "POST", "/notifications/announcements/"+annID+"/remind", nil)
	if r := dataMap(want(t, alice, 200, "POST", "/notifications/announcements/"+annID+"/remind", nil)); r["reminded"] != float64(2) {
		t.Fatalf("reminded %v, want Bob and Head", r["reminded"])
	}
	want(t, alice, 409, "POST", "/notifications/announcements/"+annID+"/remind", nil)
}

// Open screens hear about approval and calendar changes without polling.
func TestIntegrationLiveChanges(t *testing.T) {
	t.Setenv("LIVEKIT_API_KEY", "k")
	t.Setenv("LIVEKIT_API_SECRET", "secret-secret-secret-secret-secret")
	srv, spy, _ := setup(t)
	alice, bob, ws, _, bobID := seedWorkspace(t, srv, spy)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	dial := func(c *client) *websocket.Conn {
		sock, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http")+"/api/v1/ws?workspace="+ws,
			&websocket.DialOptions{HTTPClient: &http.Client{Jar: c.jar}})
		if err != nil {
			t.Fatalf("dial: %v", err)
		}
		return sock
	}
	await := func(sock *websocket.Conn, topic string) {
		for {
			_, frame, err := sock.Read(ctx)
			if err != nil {
				t.Fatalf("no %s change: %v", topic, err)
			}
			if strings.Contains(string(frame), `"changed"`) && strings.Contains(string(frame), `"`+topic+`"`) {
				return
			}
		}
	}
	aSock, bSock := dial(alice), dial(bob)
	defer func() { _ = aSock.CloseNow(); _ = bSock.CloseNow() }()
	time.Sleep(300 * time.Millisecond) // let the hub register both connections

	// Bob's request falls to the admin: Alice's list must refresh.
	var leave string
	for _, d := range dataList(want(t, bob, 200, "GET", "/approval/definitions", nil)) {
		if d.(map[string]any)["kind"] == "leave" {
			leave = d.(map[string]any)["id"].(string)
		}
	}
	want(t, bob, 201, "POST", "/approval/requests", map[string]any{"definition_id": leave, "title": "Nghỉ",
		"form_data": map[string]any{"leave_type": "Nghỉ phép năm", "start_date": "2027-03-01", "end_date": "2027-03-01", "reason": "x"}})
	await(aSock, "approval")

	// Alice is not in Bob's project but, as an administrator, may have it open.
	prj := dataMap(want(t, bob, 201, "POST", "/meegle/projects", map[string]any{"name": "P", "key": "P"}))["id"].(string)
	want(t, bob, 201, "POST", "/meegle/projects/"+prj+"/tasks", map[string]any{"title": "T"})
	await(aSock, "meegle")

	day := time.Now().AddDate(0, 0, 2)
	want(t, alice, 201, "POST", "/calendar/events", map[string]any{"title": "Họp", "start": day, "end": day.Add(time.Hour),
		"timezone": "Asia/Ho_Chi_Minh", "attendee_ids": []string{bobID}})
	await(bSock, "calendar")

	// Alice opens the room of a meeting on now: Bob gets "Đang họp" in the bell.
	now := time.Now()
	ev := dataMap(want(t, alice, 201, "POST", "/calendar/events", map[string]any{"title": "Họp gấp", "start": now, "end": now.Add(time.Hour),
		"timezone": "Asia/Ho_Chi_Minh", "attendee_ids": []string{bobID}, "with_meeting": true}))
	room := ev["meeting_id"].(string)
	want(t, alice, 200, "POST", "/meetings/"+room+"/token", nil)
	want(t, alice, 200, "POST", "/meetings/"+room+"/token", nil) // second join: still one note
	n := 0
	for _, x := range dataList(want(t, bob, 200, "GET", "/notifications?limit=30", nil)) {
		if m := x.(map[string]any); m["type"] == "calendar.meeting_started" {
			n++
			if m["data"].(map[string]any)["link"] != "/meetings?room="+room {
				t.Fatalf("link %v", m["data"])
			}
		}
	}
	if n != 1 {
		t.Fatalf("meeting started notes = %d, want 1", n)
	}

	// A manual automation run refreshes the admin's open run list.
	auto := dataMap(want(t, alice, 201, "POST", "/automations", map[string]any{"name": "Thử", "trigger_type": "webhook"}))
	want(t, alice, 200, "POST", "/automations/"+auto["id"].(string)+"/trigger", map[string]any{})
	await(aSock, "automation")
}
