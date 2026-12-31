package tests

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeLiveKit answers LiveKit's RoomService and records what the server asked for.
type fakeLiveKit struct {
	mu    sync.Mutex
	calls []string
	empty bool // nobody in the room
}

func (f *fakeLiveKit) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b, _ := io.ReadAll(r.Body)
	method := strings.TrimPrefix(r.URL.Path, "/twirp/livekit.RoomService/")
	f.mu.Lock()
	f.calls = append(f.calls, method+" "+string(b))
	empty := f.empty
	f.mu.Unlock()
	if !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	switch method {
	case "ListParticipants":
		if empty {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_, _ = w.Write([]byte(`{"participants":[{"identity":"someone","name":"Bob · Kho"}]}`))
	case "GetParticipant": // the microphone track has no "type": AUDIO is enum 0
		_, _ = w.Write([]byte(`{"identity":"someone","tracks":[{"sid":"TR_MIC"},{"sid":"TR_CAM","type":"VIDEO"}]}`))
	default:
		_, _ = w.Write([]byte(`{}`))
	}
}

func (f *fakeLiveKit) saw(prefix string) []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []string
	for _, c := range f.calls {
		if strings.HasPrefix(c, prefix) {
			out = append(out, c)
		}
	}
	return out
}

// Only invitees get into a room; the host mutes, removes and ends; company-wide meetings are for
// the boss, admins and heads to call and everyone to join; a room booked with an event moves with it.
func TestIntegrationMeetingsInCalendar(t *testing.T) {
	lk := &fakeLiveKit{}
	lkSrv := httptest.NewServer(lk)
	defer lkSrv.Close()
	t.Setenv("LIVEKIT_API_KEY", "k")
	t.Setenv("LIVEKIT_API_SECRET", "secret-secret-secret-secret-secret")
	t.Setenv("LIVEKIT_URL", lkSrv.URL)
	t.Setenv("LIVEKIT_PUBLIC_URL", "wss://video.example")
	srv, spy, _ := setup(t)
	alice, bob, ws, _, bobID := seedWorkspace(t, srv, spy)
	carol, carolID := addMember(t, srv, spy, alice, "carol@meet.io", "Carol")
	head, headID := addMember(t, srv, spy, alice, "head@meet.io", "Head")
	dept := dataMap(want(t, alice, 201, "POST", "/workspaces/"+ws+"/departments", map[string]any{"name": "Kho"}))["id"].(string)
	want(t, alice, 204, "POST", "/workspaces/"+ws+"/departments/"+dept+"/members", map[string]any{"user_id": headID})
	want(t, alice, 204, "PUT", "/workspaces/"+ws+"/departments/"+dept+"/members/"+headID+"/role", map[string]any{"role": "HEAD"})

	now := time.Now()
	ev := dataMap(want(t, alice, 201, "POST", "/calendar/events", map[string]any{"title": "Giao ban", "start": now, "end": now.Add(time.Hour),
		"timezone": "Asia/Ho_Chi_Minh", "attendee_ids": []string{bobID}, "with_meeting": true}))
	room := ev["meeting_id"].(string)

	// Invite check, on the server.
	tok := dataMap(want(t, bob, 200, "POST", "/meetings/"+room+"/token", nil))
	want(t, carol, 403, "POST", "/meetings/"+room+"/token", nil)
	want(t, carol, 403, "GET", "/meetings/"+room, nil)
	for _, m := range dataList(want(t, carol, 200, "GET", "/meetings", nil)) {
		if m.(map[string]any)["id"] == room {
			t.Fatal("an uninvited member sees the meeting in her list")
		}
	}
	// Others see a real name in the room, not an account id.
	payload, _ := base64.RawURLEncoding.DecodeString(strings.Split(tok["token"].(string), ".")[1])
	var claims map[string]any
	_ = json.Unmarshal(payload, &claims)
	if claims["name"] != "Bob" || claims["sub"] != bobID {
		t.Fatalf("token claims %v", claims)
	}

	// Waiting screen: who is inside, and whether I host.
	if r := dataMap(want(t, bob, 200, "GET", "/meetings/"+room, nil)); r["is_host"] != false || len(r["participants"].([]any)) != 1 {
		t.Fatalf("bob's room view %v", r)
	}
	if r := dataMap(want(t, alice, 200, "GET", "/meetings/"+room, nil)); r["is_host"] != true {
		t.Fatalf("alice's room view %v", r)
	}

	// Host controls: only the host; mute touches microphones only.
	want(t, bob, 403, "POST", "/meetings/"+room+"/mute", map[string]any{"identity": "someone"})
	want(t, bob, 403, "POST", "/meetings/"+room+"/end", nil)
	want(t, alice, 204, "POST", "/meetings/"+room+"/mute", map[string]any{"identity": "someone"})
	if m := lk.saw("MutePublishedTrack"); len(m) != 1 || !strings.Contains(m[0], `"track_sid":"TR_MIC"`) {
		t.Fatalf("mute calls %v", m)
	}
	want(t, alice, 204, "POST", "/meetings/"+room+"/remove", map[string]any{"identity": "someone"})
	want(t, alice, 204, "POST", "/meetings/"+room+"/end", nil)
	if len(lk.saw("RemoveParticipant")) != 1 || len(lk.saw("DeleteRoom")) != 1 {
		t.Fatalf("livekit calls %v", lk.calls)
	}

	// Whole company: a plain member may not call it, a head may, and everyone may join.
	all := map[string]any{"title": "Họp toàn công ty", "start": now, "end": now.Add(time.Hour),
		"timezone": "Asia/Ho_Chi_Minh", "company_wide": true, "with_meeting": true}
	want(t, bob, 403, "POST", "/calendar/events", all)
	big := dataMap(want(t, head, 201, "POST", "/calendar/events", all))
	if big["company_wide"] != true || len(big["attendees"].([]any)) != 4 {
		t.Fatalf("company meeting %v", big)
	}
	want(t, carol, 200, "POST", "/meetings/"+big["meeting_id"].(string)+"/token", nil)

	// Inviting a department brings its people.
	byDept := dataMap(want(t, alice, 201, "POST", "/calendar/events", map[string]any{"title": "Kho họp", "start": now, "end": now.Add(time.Hour),
		"timezone": "Asia/Ho_Chi_Minh", "dept_ids": []string{dept}}))
	if !slices.ContainsFunc(byDept["attendees"].([]any), func(a any) bool { return a.(map[string]any)["user_id"] == headID }) {
		t.Fatalf("department invite %v", byDept["attendees"])
	}

	// A room booked with the event: no double booking, and it moves with the event.
	roomID := dataMap(want(t, alice, 200, "POST", "/rooms/rooms", map[string]any{"name": "Phòng Sen", "capacity": 8}))["id"].(string)
	at := now.Add(48 * time.Hour).Truncate(time.Hour)
	slot := func(title string, h int) map[string]any {
		return map[string]any{"title": title, "start": at.Add(time.Duration(h) * time.Hour), "end": at.Add(time.Duration(h+1) * time.Hour),
			"timezone": "Asia/Ho_Chi_Minh", "room_id": roomID, "attendee_ids": []string{carolID}}
	}
	booked := dataMap(want(t, alice, 201, "POST", "/calendar/events", slot("Duyệt kế hoạch", 0)))
	if booked["room_name"] != "Phòng Sen" {
		t.Fatalf("room not on the event: %v", booked)
	}
	want(t, bob, 409, "POST", "/calendar/events", slot("Trùng phòng", 0))
	want(t, alice, 200, "PATCH", "/calendar/events/"+booked["id"].(string), slot("Duyệt kế hoạch", 3))
	want(t, bob, 201, "POST", "/calendar/events", slot("Giờ cũ đã trống", 0))
	want(t, bob, 409, "POST", "/calendar/events", slot("Giờ mới đã có người", 3))
	weekly := slot("Lặp", 6)
	weekly["recurrence"] = map[string]any{"freq": "WEEKLY"}
	want(t, alice, 422, "POST", "/calendar/events", weekly)
	want(t, alice, 204, "DELETE", "/calendar/events/"+booked["id"].(string), nil)
	want(t, bob, 201, "POST", "/calendar/events", slot("Phòng đã nhả", 3))
}

func (f *fakeLiveKit) setEmpty(v bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.empty = v
}

// Co-hosts, listen-only, who may share, the waiting room and the lock: all decided by the server.
func TestIntegrationMeetingRights(t *testing.T) {
	lk := &fakeLiveKit{}
	lkSrv := httptest.NewServer(lk)
	defer lkSrv.Close()
	t.Setenv("LIVEKIT_API_KEY", "k")
	t.Setenv("LIVEKIT_API_SECRET", "secret-secret-secret-secret-secret")
	t.Setenv("LIVEKIT_URL", lkSrv.URL)
	t.Setenv("LIVEKIT_PUBLIC_URL", "wss://video.example")
	srv, spy, _ := setup(t)
	owner, bob, _, _, bobID := seedWorkspace(t, srv, spy)
	carol, carolID := addMember(t, srv, spy, owner, "carol@meet.io", "Carol")
	dan, danID := addMember(t, srv, spy, owner, "dan@meet.io", "Dan")
	eve, eveID := addMember(t, srv, spy, owner, "eve@meet.io", "Eve")
	now := time.Now()
	// Bob, a plain member, starts it: hosting must not depend on being an admin.
	room := "/meetings/" + dataMap(want(t, bob, 201, "POST", "/calendar/events", map[string]any{"title": "Giao ban", "start": now, "end": now.Add(time.Hour),
		"timezone": "Asia/Ho_Chi_Minh", "attendee_ids": []string{carolID, danID}, "with_meeting": true}))["meeting_id"].(string)

	who := func(id string) map[string]any { return map[string]any{"identity": id} }
	video := func(c *client) map[string]any {
		t.Helper()
		r := dataMap(want(t, c, 200, "POST", room+"/token", nil))
		if r["waiting"] == true {
			t.Fatalf("still waiting: %v", r)
		}
		raw, _ := base64.RawURLEncoding.DecodeString(strings.Split(r["token"].(string), ".")[1])
		var claims struct {
			Video map[string]any `json:"video"`
			Exp   int64          `json:"exp"`
		}
		_ = json.Unmarshal(raw, &claims)
		if time.Until(time.Unix(claims.Exp, 0)) > 11*time.Minute {
			t.Fatal("a token outlives the rights it carries")
		}
		return claims.Video
	}
	view := func(c *client) map[string]any { t.Helper(); return dataMap(want(t, c, 200, "GET", room, nil)) }

	// Only the one who started it names co-hosts; a co-host has no power over them.
	want(t, carol, 403, "PATCH", room+"/rules", map[string]any{"locked": true})
	want(t, carol, 403, "POST", room+"/add-cohost", who(carolID))
	want(t, bob, 404, "POST", room+"/add-cohost", who(eveID)) // not invited
	want(t, bob, 204, "POST", room+"/add-cohost", who(carolID))
	if v := view(carol); v["is_host"] != true || v["is_owner"] != false {
		t.Fatalf("co-host view %v", v)
	}
	want(t, carol, 403, "POST", room+"/add-cohost", who(danID))
	want(t, carol, 403, "POST", room+"/remove", who(bobID))
	want(t, carol, 403, "POST", room+"/mute", who(bobID))

	// Listen-only: the token itself cannot send; the floor is given and taken.
	want(t, carol, 204, "PATCH", room+"/rules", map[string]any{"listen_only": true})
	if v := video(dan); v["canPublish"] != false || len(v["canPublishSources"].([]any)) != 0 {
		t.Fatalf("listener token %v", v)
	}
	if v := video(carol); v["canPublish"] != true || len(v["canPublishSources"].([]any)) != 4 {
		t.Fatalf("co-host token %v", v)
	}
	if u := lk.saw("UpdateParticipant"); len(u) == 0 || !strings.Contains(u[len(u)-1], `"can_publish":false`) {
		t.Fatalf("people already inside kept their voice: %v", u)
	}
	want(t, dan, 204, "POST", room+"/hand", map[string]any{"up": true})
	if view(dan)["hand"] != true {
		t.Fatal("hand not raised")
	}
	want(t, dan, 403, "POST", room+"/allow-speak", who(danID))
	want(t, bob, 204, "POST", room+"/allow-speak", who(danID))
	if v := view(dan); v["can_speak"] != true || v["hand"] != false {
		t.Fatalf("after the floor was given %v", v)
	}
	want(t, bob, 204, "POST", room+"/stop-speak", who(danID))
	if view(dan)["can_speak"] != false {
		t.Fatal("floor not taken back")
	}
	want(t, bob, 204, "PATCH", room+"/rules", map[string]any{"listen_only": false, "share_host_only": true})
	if v := video(dan); v["canPublish"] != true || len(v["canPublishSources"].([]any)) != 2 {
		t.Fatalf("sharing is for hosts, token %v", v)
	}

	// Removed people stay out until a host admits them.
	want(t, bob, 204, "POST", room+"/remove", who(danID))
	want(t, dan, 403, "POST", room+"/token", nil)
	if r := view(bob)["removed"].([]any); len(r) != 1 {
		t.Fatalf("removed list %v", r)
	}
	if r := view(dan)["removed"].([]any); len(r) != 0 {
		t.Fatal("a guest sees who was removed")
	}
	want(t, bob, 204, "POST", room+"/admit", who(danID))
	video(dan)

	// Locked: nobody new, but whoever was inside may reload, and hosts always enter.
	want(t, bob, 204, "PATCH", room+"/rules", map[string]any{"locked": true})
	video(dan)
	video(carol)

	// Everyone gone: the lock and the list at the door end with the session, co-hosts stay.
	lk.setEmpty(true)
	video(bob)
	lk.setEmpty(false)
	if v := view(carol); v["locked"] != false || v["is_host"] != true {
		t.Fatalf("fresh session %v", v)
	}
	want(t, bob, 204, "PATCH", room+"/rules", map[string]any{"locked": true})
	want(t, dan, 403, "POST", room+"/token", nil)
	want(t, bob, 204, "PATCH", room+"/rules", map[string]any{"locked": false, "waiting_room": true})

	// Waiting room: no token before a host says yes.
	if r := dataMap(want(t, dan, 200, "POST", room+"/token", nil)); r["waiting"] != true || r["token"] != "" {
		t.Fatalf("waiting reply %v", r)
	}
	if w := view(carol)["waiting"].([]any); len(w) != 1 || w[0].(map[string]any)["identity"] != danID {
		t.Fatalf("waiting list %v", w)
	}
	want(t, dan, 403, "POST", room+"/admit", who(danID))
	want(t, carol, 204, "POST", room+"/admit", who(danID))
	video(dan)
	want(t, eve, 403, "POST", room+"/token", nil)
	want(t, eve, 403, "POST", room+"/hand", map[string]any{"up": true})
}
