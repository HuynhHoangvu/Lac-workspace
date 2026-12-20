package tests

import "testing"

func TestIntegrationAttendance(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy) // alice = OWNER, bob = MEMBER

	const lat, lng = 10.7769, 106.7009
	zone := map[string]any{"name": "Văn phòng", "lat": lat, "lng": lng, "radius_m": 100}

	// ── zones: only admins mutate, everyone reads ────────────────────────
	if resp, _ := b.do("POST", "/attendance/zones", zone); resp.StatusCode != 403 {
		t.Fatalf("member create zone: want 403, got %d", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/attendance/zones", map[string]any{"name": "x", "lat": lat, "lng": lng, "radius_m": 5}); resp.StatusCode != 422 {
		t.Fatalf("radius too small: want 422, got %d", resp.StatusCode)
	}
	if resp, body := a.do("POST", "/attendance/zones", zone); resp.StatusCode != 201 {
		t.Fatalf("create zone: %d %#v", resp.StatusCode, body)
	}
	if _, zs := b.do("GET", "/attendance/zones", nil); len(dataList(zs)) != 1 {
		t.Fatalf("member sees %d zones", len(dataList(zs)))
	}

	// ── clock out before in is rejected; imprecise fix is rejected ───────
	here := map[string]any{"kind": "in", "lat": lat, "lng": lng, "accuracy_m": 10}
	if resp, _ := b.do("POST", "/attendance/clock", map[string]any{"kind": "out", "lat": lat, "lng": lng, "accuracy_m": 10}); resp.StatusCode != 409 {
		t.Fatalf("out before in: want 409, got %d", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/attendance/clock", map[string]any{"kind": "in", "lat": lat, "lng": lng, "accuracy_m": 500}); resp.StatusCode != 422 {
		t.Fatalf("imprecise fix: want 422, got %d", resp.StatusCode)
	}

	// ── inside the zone: one tap, no photo ───────────────────────────────
	resp, body := b.do("POST", "/attendance/clock", here)
	if resp.StatusCode != 201 {
		t.Fatalf("clock in: %d %#v", resp.StatusCode, body)
	}
	if rec := dataMap(body); rec["inside_zone"] != true || rec["status"] != "ok" {
		t.Fatalf("inside record: %#v", rec)
	}
	if resp, _ := b.do("POST", "/attendance/clock", here); resp.StatusCode != 409 {
		t.Fatalf("double clock in: want 409, got %d", resp.StatusCode)
	}

	// ── outside the zone: photo + reason are mandatory ───────────────────
	far := map[string]any{"kind": "out", "lat": 10.80, "lng": 106.70, "accuracy_m": 12}
	if resp, _ := b.do("POST", "/attendance/clock", far); resp.StatusCode != 422 {
		t.Fatalf("outside without reason/photo: want 422, got %d", resp.StatusCode)
	}
	far["reason"] = "Gặp khách hàng"
	if resp, _ := b.do("POST", "/attendance/clock", far); resp.StatusCode != 422 {
		t.Fatalf("outside without photo: want 422, got %d", resp.StatusCode)
	}
	resp, up := b.do("POST", "/files", map[string]any{"filename": "p.jpg", "content_type": "image/jpeg", "size_bytes": 1234})
	if resp.StatusCode != 201 {
		t.Fatalf("create file: %d %#v", resp.StatusCode, up)
	}
	fileID := dataMap(up)["file"].(map[string]any)["id"].(string)
	far["photo_file_id"] = fileID
	if resp, _ := b.do("POST", "/attendance/clock", far); resp.StatusCode != 422 {
		t.Fatalf("photo not confirmed: want 422, got %d", resp.StatusCode)
	}
	if resp, body := b.do("POST", "/files/"+fileID+"/confirm", map[string]any{"size_bytes": 1234}); resp.StatusCode != 200 {
		t.Fatalf("confirm file: %d %#v", resp.StatusCode, body)
	}
	resp, body = b.do("POST", "/attendance/clock", far)
	if resp.StatusCode != 201 {
		t.Fatalf("outside clock out: %d %#v", resp.StatusCode, body)
	}
	rec := dataMap(body)
	if rec["inside_zone"] != false || rec["status"] != "pending" || rec["photo_file_id"] != fileID {
		t.Fatalf("outside record: %#v", rec)
	}
	recID := rec["id"].(string)

	// ── review: admins only; notifications both ways ─────────────────────
	if n := notifTypes(t, a)["attendance.pending"]; n != 1 {
		t.Fatalf("alice pending notifications = %d", n)
	}
	if resp, _ := b.do("GET", "/attendance/pending", nil); resp.StatusCode != 403 {
		t.Fatalf("member pending: want 403, got %d", resp.StatusCode)
	}
	if _, p := a.do("GET", "/attendance/pending", nil); len(dataList(p)) != 1 {
		t.Fatalf("pending = %d", len(dataList(p)))
	}
	if resp, _ := b.do("POST", "/attendance/records/"+recID+"/review", map[string]any{"decision": "approve"}); resp.StatusCode != 403 {
		t.Fatalf("member review: want 403, got %d", resp.StatusCode)
	}
	resp, body = a.do("POST", "/attendance/records/"+recID+"/review", map[string]any{"decision": "approve", "note": "OK"})
	if resp.StatusCode != 200 || dataMap(body)["status"] != "approved" {
		t.Fatalf("approve: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := a.do("POST", "/attendance/records/"+recID+"/review", map[string]any{"decision": "reject"}); resp.StatusCode != 409 {
		t.Fatalf("re-review: want 409, got %d", resp.StatusCode)
	}
	if n := notifTypes(t, b)["attendance.approved"]; n != 1 {
		t.Fatalf("bob approved notifications = %d", n)
	}

	// ── today + report ───────────────────────────────────────────────────
	_, today := b.do("GET", "/attendance/today", nil)
	if len(dataMap(today)["records"].([]any)) != 2 {
		t.Fatalf("today: %#v", dataMap(today))
	}
	_, rp := b.do("GET", "/attendance/report", nil)
	r := dataMap(rp)
	if r["days_worked"] != float64(1) || r["outside_zone"] != float64(1) || r["missing_clock_out"] != float64(0) {
		t.Fatalf("report: %#v", r)
	}
	if resp, _ := b.do("GET", "/attendance/records?month=nope", nil); resp.StatusCode != 422 {
		t.Fatalf("bad month: want 422, got %d", resp.StatusCode)
	}
}
