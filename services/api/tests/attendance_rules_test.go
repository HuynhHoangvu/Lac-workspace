package tests

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/lark-platform/api/internal/attendance"
)

// Shifts, holidays and approved leave shape the monthly sheet.
func TestIntegrationAttendanceSheet(t *testing.T) {
	srv, spy, pool := setup(t)
	a, b, ws, _, bobID := seedWorkspace(t, srv, spy) // alice OWNER, bob MEMBER

	shift := map[string]any{"name": "Hành chính", "start_min": 8 * 60, "end_min": 17 * 60, "grace_min": 10}
	if resp, _ := b.do("POST", "/attendance/shifts", shift); resp.StatusCode != 403 {
		t.Fatalf("member creates shift: %d, want 403", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/attendance/shifts", map[string]any{"name": "x", "start_min": 600, "end_min": 500}); resp.StatusCode != 422 {
		t.Fatalf("end before start: %d, want 422", resp.StatusCode)
	}
	if resp, body := a.do("POST", "/attendance/shifts", shift); resp.StatusCode != 201 {
		t.Fatalf("create shift: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := a.do("POST", "/attendance/shifts", shift); resp.StatusCode != 409 {
		t.Fatalf("second company shift: %d, want 409", resp.StatusCode)
	}

	// HR manages holidays too; members do not.
	if resp, _ := b.do("POST", "/attendance/holidays", map[string]any{"day": "2025-03-05", "name": "Lễ"}); resp.StatusCode != 403 {
		t.Fatalf("member adds holiday: %d, want 403", resp.StatusCode)
	}
	if resp, _ := a.do("PUT", "/workspaces/"+ws+"/members/"+bobID+"/hr", map[string]any{"is_hr": true}); resp.StatusCode != 204 {
		t.Fatalf("make bob HR: %d", resp.StatusCode)
	}
	if resp, body := b.do("POST", "/attendance/holidays", map[string]any{"day": "2025-03-05", "name": "Lễ"}); resp.StatusCode != 201 {
		t.Fatalf("HR adds holiday: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := a.do("PUT", "/workspaces/"+ws+"/members/"+bobID+"/hr", map[string]any{"is_hr": false}); resp.StatusCode != 204 {
		t.Fatalf("unset HR: %d", resp.StatusCode)
	}
	if _, h := b.do("GET", "/attendance/holidays?year=2025", nil); len(dataList(h)) != 1 {
		t.Fatalf("holidays: %#v", h)
	}

	// Approved leave on Thu 6 and Fri 7 March 2025.
	resp, body := a.do("POST", "/approval/definitions", map[string]any{"name": "Nghỉ", "group_name": "Nghỉ phép", "kind": "leave", "approver_type": "admin"})
	if resp.StatusCode != 201 && resp.StatusCode != 200 {
		t.Fatalf("leave definition: %d %#v", resp.StatusCode, body)
	}
	resp, body = b.do("POST", "/approval/requests", map[string]any{"definition_id": dataMap(body)["id"], "title": "Nghỉ",
		"form_data": map[string]any{"start_date": "2025-03-06", "end_date": "2025-03-07"}})
	if resp.StatusCode != 201 && resp.StatusCode != 200 {
		t.Fatalf("leave request: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := a.do("POST", "/approval/requests/"+dataMap(body)["id"].(string)+"/action", map[string]any{"action": "approve"}); resp.StatusCode != 200 {
		t.Fatalf("approve leave: %d", resp.StatusCode)
	}

	loc, _ := time.LoadLocation("Asia/Ho_Chi_Minh")
	rec := func(kind string, day, hh, mm int) {
		at := time.Date(2025, 3, day, hh, mm, 0, 0, loc)
		if _, err := pool.Exec(context.Background(), `INSERT INTO attendance_records (id, tenant_id, user_id, kind, at, lat, lng, accuracy_m, inside_zone)
			VALUES ($1,$2,$3,$4,$5,0,0,10,true)`, fmt.Sprintf("r-%s-%d-%d", kind, day, hh), ws, bobID, kind, at); err != nil {
			t.Fatal(err)
		}
	}
	rec("in", 3, 8, 5)   // within grace
	rec("out", 3, 17, 0) // on time
	rec("in", 4, 8, 20)  // 20 minutes late
	rec("out", 4, 16, 30)
	rec("in", 10, 8, 0) // forgot to clock out

	_, rp := b.do("GET", "/attendance/report?month=2025-03", nil)
	r := dataMap(rp)
	want := map[string]float64{"days_worked": 3, "late": 1, "early": 1, "holidays": 1, "leave_days": 2, "missing_clock_out": 1, "absent": 21 - 3 - 1 - 2}
	for k, v := range want {
		if r[k] != v {
			t.Errorf("%s = %v, want %v", k, r[k], v)
		}
	}
	days := r["days"].([]any)
	status := func(i int) map[string]any { return days[i-1].(map[string]any) }
	if d := status(4); d["late_min"] != float64(20) || d["early_min"] != float64(30) {
		t.Errorf("4 March: %#v", d)
	}
	if d := status(3); d["late_min"] != float64(0) {
		t.Errorf("3 March within grace: %#v", d)
	}
	for day, st := range map[int]string{1: "off", 5: "holiday", 6: "leave", 7: "leave", 11: "absent"} {
		if status(day)["status"] != st {
			t.Errorf("%d March = %v, want %s", day, status(day)["status"], st)
		}
	}
	// Other modules read who is away: name and dates only, never the reason, clipped to the range, for any colleague.
	_, aw := a.do("GET", "/attendance/away?from=2025-03-07&to=2025-03-31&user_ids="+bobID, nil)
	if l := dataList(aw); len(l) != 1 || fmt.Sprint(l[0]) != fmt.Sprint(map[string]any{"user_id": bobID, "name": "Bob", "from": "2025-03-07", "to": "2025-03-07"}) {
		t.Fatalf("away: %#v", aw)
	}
	if _, aw := b.do("GET", "/attendance/away?from=2025-04-01&to=2025-04-30", nil); len(dataList(aw)) != 0 {
		t.Fatalf("away in April: %#v", aw)
	}
	if resp, _ := b.do("GET", "/attendance/away?from=2025-03-31&to=2025-03-01", nil); resp.StatusCode != 422 {
		t.Fatalf("away bad range: %d, want 422", resp.StatusCode)
	}
	// A head or HR may read someone's sheet; a colleague may not.
	if resp, _ := a.do("GET", "/attendance/report?month=2025-03&user_id="+bobID, nil); resp.StatusCode != 200 {
		t.Fatalf("admin reads bob's sheet: %d", resp.StatusCode)
	}
}

type noteSpy map[string]string // key: user, value: title of the last reminder

func (s noteSpy) Notify(_ context.Context, _ string, users []string, _, _, title, _, _ string, _ map[string]any) error {
	for _, u := range users {
		s[u] = title
	}
	return nil
}

// People are told to clock in around the start of their shift and out once it is over, never on
// a day off.
func TestIntegrationAttendanceReminders(t *testing.T) {
	srv, spy, pool := setup(t)
	a, _, ws, aliceID, bobID := seedWorkspace(t, srv, spy)
	loc, _ := time.LoadLocation("Asia/Ho_Chi_Minh")
	monday := time.Date(2025, 3, 3, 0, 0, 0, 0, loc)
	remind := func(at time.Time) noteSpy {
		got := noteSpy{}
		attendance.New(attendance.Deps{DB: pool, Notifier: got}).Remind(context.Background(), at)
		return got
	}
	at := func(h, m int) time.Time { return monday.Add(time.Duration(h*60+m) * time.Minute) }
	if n := remind(at(9, 0)); len(n) != 0 {
		t.Fatalf("no shift, yet reminded: %v", n)
	}
	want(t, a, 201, "POST", "/attendance/shifts", map[string]any{"name": "Ca", "start_min": 480, "end_min": 1020, "weekdays": []int{1, 2, 3, 4, 5}})
	if n := remind(at(7, 49)); len(n) != 0 {
		t.Fatalf("too early: %v", n)
	}
	if n := remind(at(7, 50)); len(n) != 2 || n[bobID] != "Đến giờ vào ca" {
		t.Fatalf("before the shift: %v", n)
	}
	clock := func(user, kind string, when time.Time) {
		if _, err := pool.Exec(context.Background(), `INSERT INTO attendance_records (id, tenant_id, user_id, kind, at, lat, lng, accuracy_m, inside_zone, status)
			VALUES ($1, $2, $3, $4, $5, 0, 0, 5, true, 'ok')`, "r-"+user+kind, ws, user, kind, when); err != nil {
			t.Fatal(err)
		}
	}
	clock(bobID, "in", at(8, 0))
	if n := remind(at(9, 0)); len(n) != 1 || n[aliceID] == "" {
		t.Fatalf("only alice is missing: %v", n)
	}
	if n := remind(at(17, 0)); len(n) != 1 || n[bobID] != "Bạn chưa ra ca" {
		t.Fatalf("after the shift: %v", n)
	}
	clock(bobID, "out", at(17, 5))
	if n := remind(at(17, 10)); len(n) != 0 {
		t.Fatalf("everything is done: %v", n)
	}
	if n := remind(monday.AddDate(0, 0, -1).Add(9 * time.Hour)); len(n) != 0 {
		t.Fatalf("Sunday: %v", n)
	}
	want(t, a, 201, "POST", "/attendance/holidays", map[string]any{"day": "2025-03-04", "name": "Lễ"})
	if n := remind(at(33, 0)); len(n) != 0 {
		t.Fatalf("holiday: %v", n)
	}
}

// Auto clock-in on app open, its undo, and the office QR code.
func TestIntegrationAttendanceAutoAndQR(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy)

	const lat, lng = 10.7769, 106.7009
	if resp, _ := a.do("POST", "/attendance/zones", map[string]any{"name": "VP", "lat": lat, "lng": lng, "radius_m": 100}); resp.StatusCode != 201 {
		t.Fatalf("zone: %d", resp.StatusCode)
	}
	loc, _ := time.LoadLocation("Asia/Ho_Chi_Minh")
	now := time.Now().In(loc)
	nowMin := now.Hour()*60 + now.Minute()
	start := min(nowMin, 1439)
	resp, body := a.do("POST", "/attendance/shifts", map[string]any{"name": "Ca", "start_min": start, "end_min": min(start+60, 1440),
		"weekdays": []int{0, 1, 2, 3, 4, 5, 6}})
	if resp.StatusCode != 201 {
		t.Fatalf("shift: %d %#v", resp.StatusCode, body)
	}
	shiftID := dataMap(body)["id"].(string)

	if _, today := b.do("GET", "/attendance/today", nil); dataMap(today)["auto_open"] != true {
		t.Fatalf("auto should be open: %#v", dataMap(today))
	}
	auto := map[string]any{"kind": "in", "lat": 10.80, "lng": 106.70, "accuracy_m": 10, "auto": true}
	if resp, _ := b.do("POST", "/attendance/clock", auto); resp.StatusCode != 422 {
		t.Fatalf("auto outside zone: %d, want 422", resp.StatusCode)
	}
	auto["lat"], auto["lng"] = lat, lng
	resp, body = b.do("POST", "/attendance/clock", auto)
	if resp.StatusCode != 201 || dataMap(body)["source"] != "auto" {
		t.Fatalf("auto clock-in: %d %#v", resp.StatusCode, body)
	}
	autoID := dataMap(body)["id"].(string)
	if resp, _ := b.do("POST", "/attendance/clock", map[string]any{"kind": "out", "lat": lat, "lng": lng, "accuracy_m": 10, "auto": true}); resp.StatusCode != 422 {
		t.Fatalf("auto clock-out: %d, want 422", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/attendance/records/"+autoID+"/undo", nil); resp.StatusCode != 404 {
		t.Fatalf("someone else undoes: %d, want 404", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/attendance/records/"+autoID+"/undo", nil); resp.StatusCode != 204 {
		t.Fatalf("undo: %d", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/attendance/records/"+autoID+"/undo", nil); resp.StatusCode != 404 {
		t.Fatalf("undo twice: %d, want 404", resp.StatusCode)
	}
	// A tap clock-in is not undone this way, and a second auto clock-in that day is refused.
	resp, body = b.do("POST", "/attendance/clock", map[string]any{"kind": "in", "lat": lat, "lng": lng, "accuracy_m": 10})
	if resp.StatusCode != 201 {
		t.Fatalf("tap: %d", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/attendance/records/"+dataMap(body)["id"].(string)+"/undo", nil); resp.StatusCode != 409 {
		t.Fatalf("undo tap: %d, want 409", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/attendance/clock", map[string]any{"kind": "out", "lat": lat, "lng": lng, "accuracy_m": 10}); resp.StatusCode != 201 {
		t.Fatalf("tap out: %d", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/attendance/clock", auto); resp.StatusCode != 409 {
		t.Fatalf("auto after clocking today: %d, want 409", resp.StatusCode)
	}

	// Outside the morning window the app must not clock in by itself.
	far := nowMin + 240
	if far > 1380 {
		far = max(nowMin-240, 0)
	}
	if resp, _ := a.do("PATCH", "/attendance/shifts/"+shiftID, map[string]any{"name": "Ca", "start_min": far, "end_min": far + 30,
		"weekdays": []int{0, 1, 2, 3, 4, 5, 6}}); resp.StatusCode != 200 {
		t.Fatalf("move shift: %d", resp.StatusCode)
	}
	if nowMin >= 240 || far >= nowMin+240 { // skip the boundary case just after midnight
		if _, today := a.do("GET", "/attendance/today", nil); dataMap(today)["auto_open"] != false {
			t.Fatalf("auto should be closed: %#v", dataMap(today))
		}
	}

	// ── QR: only admins and HR show it; a code is signed, short-lived and single-use per person.
	if resp, _ := b.do("GET", "/attendance/qr", nil); resp.StatusCode != 403 {
		t.Fatalf("member shows QR: %d, want 403", resp.StatusCode)
	}
	_, q := a.do("GET", "/attendance/qr", nil)
	token, _ := dataMap(q)["token"].(string)
	if token == "" || dataMap(q)["png"] == nil {
		t.Fatalf("qr: %#v", q)
	}
	for _, bad := range []string{token + "x", "1." + token[len(token)-22:], "abc"} {
		if resp, _ := b.do("POST", "/attendance/clock", map[string]any{"kind": "in", "qr": bad}); resp.StatusCode != 422 {
			t.Fatalf("bad token %q: %d, want 422", bad, resp.StatusCode)
		}
	}
	resp, body = b.do("POST", "/attendance/clock", map[string]any{"kind": "in", "qr": token})
	if resp.StatusCode != 201 || dataMap(body)["source"] != "qr" || dataMap(body)["inside_zone"] != true {
		t.Fatalf("qr clock-in: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := b.do("POST", "/attendance/clock", map[string]any{"kind": "out", "qr": token}); resp.StatusCode != 409 {
		t.Fatalf("qr replay: %d, want 409", resp.StatusCode)
	}
}
