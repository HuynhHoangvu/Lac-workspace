package tests

import (
	"net/url"
	"testing"
	"time"
)

func notifTypes(t *testing.T, c *client) map[string]int {
	t.Helper()
	_, body := c.do("GET", "/notifications", nil)
	out := map[string]int{}
	for _, raw := range dataList(body) {
		out[raw.(map[string]any)["type"].(string)]++
	}
	return out
}

func rng(from, to time.Time) string {
	return "from=" + url.QueryEscape(from.Format(time.RFC3339)) + "&to=" + url.QueryEscape(to.Format(time.RFC3339))
}

func TestIntegrationCalendar(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, bobID := seedWorkspace(t, srv, spy)
	loc, _ := time.LoadLocation("Asia/Ho_Chi_Minh")
	day := time.Now().In(loc).AddDate(0, 0, 3)
	at := func(h, m int) time.Time { return time.Date(day.Year(), day.Month(), day.Day(), h, m, 0, 0, loc) }

	// ── create with attendee + meeting ───────────────────────────────────
	resp, body := a.do("POST", "/calendar/events", map[string]any{
		"title": "Họp kế hoạch", "start": at(9, 0), "end": at(10, 0), "timezone": "Asia/Ho_Chi_Minh",
		"attendee_ids": []string{bobID}, "with_meeting": true, "reminders": []int{10, 10, 30},
		"location": "Phòng 3",
	})
	if resp.StatusCode != 201 {
		t.Fatalf("create: %d %#v", resp.StatusCode, body)
	}
	ev := dataMap(body)
	evID := ev["id"].(string)
	if ev["meeting_id"] == nil || len(ev["attendees"].([]any)) != 2 || len(ev["reminders"].([]any)) != 2 {
		t.Fatalf("create payload: %#v", ev)
	}
	if n := notifTypes(t, b)["calendar.invited"]; n != 1 {
		t.Fatalf("bob invite notifications = %d", n)
	}

	// ── both see it; RSVP ────────────────────────────────────────────────
	window := rng(at(0, 0), at(0, 0).AddDate(0, 0, 1))
	for name, c := range map[string]*client{"alice": a, "bob": b} {
		_, l := c.do("GET", "/calendar/events?"+window, nil)
		if len(dataList(l)) != 1 {
			t.Fatalf("%s sees %d events", name, len(dataList(l)))
		}
	}
	if resp, _ := b.do("POST", "/calendar/events/"+evID+"/rsvp", map[string]any{"status": "accepted"}); resp.StatusCode != 204 {
		t.Fatalf("rsvp: %d", resp.StatusCode)
	}
	_, l := b.do("GET", "/calendar/events?"+window, nil)
	if dataList(l)[0].(map[string]any)["my_rsvp"] != "accepted" {
		t.Fatal("rsvp not reflected")
	}
	if resp, _ := b.do("PATCH", "/calendar/events/"+evID, map[string]any{"title": "x", "start": at(9, 0), "end": at(10, 0)}); resp.StatusCode != 403 {
		t.Fatalf("attendee edit: want 403, got %d", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/calendar/events/"+evID+"/rsvp", map[string]any{"status": "declined"}); resp.StatusCode != 400 {
		t.Fatalf("organizer rsvp: want 400, got %d", resp.StatusCode)
	}

	// ── validation ───────────────────────────────────────────────────────
	if resp, _ := a.do("POST", "/calendar/events", map[string]any{"title": "bad", "start": at(10, 0), "end": at(9, 0)}); resp.StatusCode != 422 {
		t.Fatalf("end before start: want 422, got %d", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/calendar/events", map[string]any{"title": "bad", "start": at(9, 0), "end": at(10, 0), "attendee_ids": []string{"nobody"}}); resp.StatusCode != 422 {
		t.Fatalf("unknown attendee: want 422, got %d", resp.StatusCode)
	}
	if resp, _ := a.do("GET", "/calendar/events?"+rng(at(0, 0), at(0, 0).AddDate(0, 0, 100)), nil); resp.StatusCode != 400 {
		t.Fatalf("range > 92 days: want 400, got %d", resp.StatusCode)
	}

	// ── private event: invisible to outsiders, masked in free/busy ───────
	_, pb := a.do("POST", "/calendar/events", map[string]any{
		"title": "Khám sức khoẻ", "start": at(14, 0), "end": at(15, 0), "visibility": "private",
	})
	privID := dataMap(pb)["id"].(string)
	if resp, _ := b.do("GET", "/calendar/events/"+privID, nil); resp.StatusCode != 404 {
		t.Fatalf("outsider get: want 404, got %d", resp.StatusCode)
	}
	_, alice := a.do("GET", "/me", nil)
	aliceID := dataMap(alice)["id"].(string)
	_, fb := b.do("GET", "/calendar/freebusy?users="+aliceID+"&"+window, nil)
	titles := map[string]bool{}
	for _, raw := range dataMap(fb)["busy"].([]any) {
		titles[raw.(map[string]any)["title"].(string)] = true
	}
	if !titles["Họp kế hoạch"] || !titles["Bận"] || titles["Khám sức khoẻ"] {
		t.Fatalf("freebusy titles: %v", titles)
	}

	// ── recurring: weekly Mon/Wed, delete one occurrence ─────────────────
	monday := at(8, 0)
	for monday.Weekday() != time.Monday {
		monday = monday.AddDate(0, 0, 1)
	}
	_, rb := a.do("POST", "/calendar/events", map[string]any{
		"title": "Standup", "start": monday, "end": monday.Add(15 * time.Minute), "timezone": "Asia/Ho_Chi_Minh",
		"recurrence": map[string]any{"freq": "WEEKLY", "by_weekday": []int{1, 3}, "count": 6},
	})
	recID := dataMap(rb)["id"].(string)
	span := rng(monday.AddDate(0, 0, -1), monday.AddDate(0, 0, 30))
	countStandups := func() int {
		_, l := a.do("GET", "/calendar/events?"+span, nil)
		n := 0
		for _, raw := range dataList(l) {
			if raw.(map[string]any)["event_id"] == recID {
				n++
			}
		}
		return n
	}
	if n := countStandups(); n != 6 {
		t.Fatalf("standups = %d, want 6", n)
	}
	second := monday.AddDate(0, 0, 2) // Wednesday
	if resp, _ := a.do("DELETE", "/calendar/events/"+recID+"?occurrence="+url.QueryEscape(second.Format(time.RFC3339)), nil); resp.StatusCode != 204 {
		t.Fatalf("delete occurrence: %d", resp.StatusCode)
	}
	if n := countStandups(); n != 5 {
		t.Fatalf("after exdate standups = %d, want 5", n)
	}
	if resp, _ := a.do("DELETE", "/calendar/events/"+recID+"?occurrence="+url.QueryEscape(second.Add(time.Hour).Format(time.RFC3339)), nil); resp.StatusCode != 422 {
		t.Fatalf("bogus occurrence: want 422, got %d", resp.StatusCode)
	}

	// ── all-day snapping ─────────────────────────────────────────────────
	_, ad := a.do("POST", "/calendar/events", map[string]any{
		"title": "Nghỉ phép", "all_day": true, "start": at(13, 0), "end": at(13, 0).AddDate(0, 0, 1), "timezone": "Asia/Ho_Chi_Minh",
	})
	adv := dataMap(ad)
	s, _ := time.Parse(time.RFC3339, adv["start"].(string))
	e, _ := time.Parse(time.RFC3339, adv["end"].(string))
	if !s.Equal(at(0, 0)) || !e.Equal(at(0, 0).AddDate(0, 0, 2)) {
		t.Fatalf("all-day snap: %v → %v", s.In(loc), e.In(loc))
	}

	// ── cancel notifies the attendee; product toggle gates the API ──────
	if resp, _ := a.do("DELETE", "/calendar/events/"+evID, nil); resp.StatusCode != 204 {
		t.Fatalf("delete: %d", resp.StatusCode)
	}
	if n := notifTypes(t, b)["calendar.cancelled"]; n != 1 {
		t.Fatalf("cancel notifications = %d", n)
	}
	a.do("PATCH", "/admin/settings/products", map[string]any{"products": map[string]any{"calendar": false}})
	if resp, body := b.do("GET", "/calendar/events?"+window, nil); resp.StatusCode != 403 || errCode(body) != "PRODUCT_DISABLED" {
		t.Fatalf("calendar disabled: %d %#v", resp.StatusCode, body)
	}
	a.do("PATCH", "/admin/settings/products", map[string]any{"products": map[string]any{"calendar": true}})

	// ── reminder: event in 5 min with a 10 min reminder is due now ───────
	soon := time.Now().Add(5 * time.Minute).Truncate(time.Minute)
	a.do("POST", "/calendar/events", map[string]any{
		"title": "Gọi khách hàng", "start": soon, "end": soon.Add(30 * time.Minute),
		"attendee_ids": []string{bobID}, "reminders": []int{10},
	})
	deadline := time.Now().Add(40 * time.Second) // worker ticks every 30s
	for notifTypes(t, b)["calendar.reminder"] != 1 || notifTypes(t, a)["calendar.reminder"] != 1 {
		if time.Now().After(deadline) {
			t.Fatalf("reminders not delivered: bob=%v alice=%v", notifTypes(t, b), notifTypes(t, a))
		}
		time.Sleep(time.Second)
	}
}
