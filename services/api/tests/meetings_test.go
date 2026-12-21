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
}

func (f *fakeLiveKit) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b, _ := io.ReadAll(r.Body)
	method := strings.TrimPrefix(r.URL.Path, "/twirp/livekit.RoomService/")
	f.mu.Lock()
	f.calls = append(f.calls, method+" "+string(b))
	f.mu.Unlock()
	if !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	switch method {
	case "ListParticipants":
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
