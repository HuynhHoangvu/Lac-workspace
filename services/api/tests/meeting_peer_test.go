package tests

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// Video without LiveKit: the API lists who is inside with their rights, passes opening messages only
// between people on that list, and takes people off it.
func TestIntegrationMeetingBuiltInVideo(t *testing.T) {
	srv, spy, pool := setup(t)
	alice, bob, ws, aliceID, bobID := seedWorkspace(t, srv, spy)
	carol, _ := addMember(t, srv, spy, alice, "carol@peer.io", "Carol")
	now := time.Now()
	invited := []string{bobID}
	dan, danID := addMember(t, srv, spy, alice, "dan@peer.io", "Dan")
	invited = append(invited, danID)
	id := dataMap(want(t, alice, 201, "POST", "/calendar/events", map[string]any{"title": "Giao ban", "start": now, "end": now.Add(time.Hour),
		"timezone": "Asia/Ho_Chi_Minh", "attendee_ids": invited, "with_meeting": true}))["meeting_id"].(string)
	room := "/meetings/" + id

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	sock, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http")+"/api/v1/ws?workspace="+ws,
		&websocket.DialOptions{HTTPClient: &http.Client{Jar: bob.jar}})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = sock.CloseNow() }()
	signal := func() map[string]any { // the next meeting signal Bob's tab gets
		t.Helper()
		for {
			_, b, err := sock.Read(ctx)
			if err != nil {
				t.Fatal(err)
			}
			var e struct {
				Type string         `json:"type"`
				Data map[string]any `json:"data"`
			}
			_ = json.Unmarshal(b, &e)
			if e.Type == "meeting.signal" {
				return e.Data
			}
		}
	}
	enter := func(c *client) string {
		t.Helper()
		r := dataMap(want(t, c, 200, "POST", room+"/token", nil))
		if r["built_in"] != true || r["token"] == "" || len(r["ice_servers"].([]any)) == 0 {
			t.Fatalf("token reply %v", r)
		}
		return r["token"].(string)
	}
	alive := func(c *client, s string) map[string]any {
		t.Helper()
		return dataMap(want(t, c, 200, "POST", room+"/alive", map[string]any{"session": s}))
	}
	offer := func(from, to, toID string) map[string]any {
		return map[string]any{"session": from, "to": toID, "to_session": to, "kind": "offer", "n": 1, "sdp": "v=0"}
	}

	a, b := enter(alice), enter(bob)
	if p := alive(alice, a)["peers"].([]any); len(p) != 2 {
		t.Fatalf("peers %v", p)
	}
	want(t, carol, 403, "POST", room+"/token", nil)
	want(t, carol, 403, "POST", room+"/alive", map[string]any{"session": a})
	want(t, carol, 403, "POST", room+"/signal", offer(a, b, bobID))

	// Messages pass between the two tabs that are inside, and only under the sender's own session.
	want(t, alice, 204, "POST", room+"/signal", offer(a, b, bobID))
	if s := signal(); s["from"] != aliceID || s["from_session"] != a || s["to_session"] != b || s["sdp"] != "v=0" || s["meeting_id"] != id {
		t.Fatalf("signal %v", s)
	}
	want(t, alice, 404, "POST", room+"/signal", offer(b, b, bobID))
	want(t, alice, 404, "POST", room+"/signal", offer(a, "old", bobID))

	// Rights reach everyone through the list.
	want(t, alice, 204, "PATCH", room+"/rules", map[string]any{"listen_only": true})
	for _, x := range alive(alice, a)["peers"].([]any) {
		if p := x.(map[string]any); p["can_speak"] != (p["identity"] == aliceID) {
			t.Fatalf("rights in the list %v", p)
		}
	}
	want(t, bob, 403, "POST", room+"/mute", map[string]any{"identity": aliceID})
	want(t, alice, 204, "POST", room+"/mute", map[string]any{"identity": bobID})
	if s := signal(); s["kind"] != "mute" {
		t.Fatalf("mute signal %v", s)
	}

	// Another tab takes over; the first one is told.
	b2 := enter(bob)
	if g := alive(bob, b)["gone"]; g != "replaced" {
		t.Fatalf("old tab: %v", g)
	}
	want(t, bob, 204, "POST", room+"/leave", map[string]any{"session": b}) // closing the old tab keeps the new one
	if g := alive(bob, b2)["gone"]; g != "" {
		t.Fatalf("new tab: %v", g)
	}

	// Removed: off the list, cannot send, cannot come back.
	want(t, alice, 204, "POST", room+"/remove", map[string]any{"identity": bobID})
	if g := alive(bob, b2)["gone"]; g != "removed" {
		t.Fatalf("removed: %v", g)
	}
	want(t, bob, 404, "POST", room+"/signal", offer(b2, a, aliceID))
	want(t, bob, 403, "POST", room+"/token", nil)

	// Alice and five more fill the room; Dan waits for a free place.
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	for i := range 5 {
		u := fmt.Sprintf("peer_%d", i)
		exec(`INSERT INTO users (id, email, display_name) VALUES ($1, $1 || '@peer.io', $1)`, u)
		exec(`INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES ($2, $1, $2, 'MEMBER', 'active')`, ws, u)
		exec(`INSERT INTO meeting_people (meeting_id, user_id, tenant_id, door, session, seen_at) VALUES ($1, $2, $3, 'admitted', $2, now())`, id, u, ws)
	}
	want(t, dan, 409, "POST", room+"/token", nil)
	a = enter(alice)                                                                                 // someone inside may still reload
	exec(`UPDATE meeting_people SET seen_at = now() - interval '1 minute' WHERE user_id = 'peer_0'`) // closed the laptop
	d := enter(dan)
	want(t, dan, 204, "POST", room+"/leave", map[string]any{"session": d})
	if p := alive(alice, a)["peers"].([]any); len(p) != 5 {
		t.Fatalf("after leaving: %v", p)
	}

	want(t, alice, 204, "POST", room+"/end", nil)
	if g := alive(alice, a)["gone"]; g != "ended" {
		t.Fatalf("ended: %v", g)
	}
	if p := dataMap(want(t, alice, 200, "GET", room, nil))["participants"].([]any); len(p) != 0 {
		t.Fatalf("still inside after the end: %v", p)
	}
}
