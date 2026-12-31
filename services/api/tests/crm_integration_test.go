package tests

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal/crm"
	"github.com/lark-platform/api/internal/notifications"
)

// sales is a small company: alice owns it, lead heads the sales department with an and binh in it.
type sales struct {
	srv                         *httptest.Server
	db                          *pgxpool.Pool
	spy                         *mailSpy
	alice, bob, lead, an, binh  *client
	bobID, leadID, anID, binhID string
	ws                          string
	stages                      []map[string]any
}

func newSales(t *testing.T) *sales {
	t.Helper()
	srv, spy, db := setup(t)
	s := &sales{srv: srv, db: db, spy: spy}
	s.alice, s.bob, s.ws, _, s.bobID = seedWorkspace(t, srv, spy)
	s.lead, s.leadID = addMember(t, srv, spy, s.alice, "lead@chat.io", "Nam")
	s.an, s.anID = addMember(t, srv, spy, s.alice, "an@chat.io", "An")
	s.binh, s.binhID = addMember(t, srv, spy, s.alice, "binh@chat.io", "Bình")
	dept := dataMap(want(t, s.alice, 201, "POST", "/workspaces/"+s.ws+"/departments", map[string]any{"name": "Kinh doanh"}))["id"].(string)
	for _, uid := range []string{s.leadID, s.anID, s.binhID} {
		want(t, s.alice, 204, "POST", "/workspaces/"+s.ws+"/departments/"+dept+"/members", map[string]any{"user_id": uid})
	}
	want(t, s.alice, 204, "PUT", "/workspaces/"+s.ws+"/departments/"+dept+"/members/"+s.leadID+"/role", map[string]any{"role": "HEAD"})
	want(t, s.alice, 204, "PUT", "/crm/roles/"+s.leadID, map[string]any{"role": "lead"})
	want(t, s.alice, 204, "PUT", "/crm/roles/"+s.anID, map[string]any{"role": "seller"})
	want(t, s.alice, 204, "PUT", "/crm/roles/"+s.binhID, map[string]any{"role": "seller"})
	for _, st := range dataMap(want(t, s.alice, 200, "GET", "/crm/me", nil))["stage_list"].([]any) {
		s.stages = append(s.stages, st.(map[string]any))
	}
	if len(s.stages) != 5 || s.stages[4]["kind"] != "won" {
		t.Fatalf("starter stages %v", s.stages)
	}
	return s
}

func (s *sales) stage(i int) string { return s.stages[i]["id"].(string) }

func add(t *testing.T, c *client, name, phone string, value int) map[string]any {
	t.Helper()
	return dataMap(want(t, c, 200, "POST", "/crm/customers", map[string]any{"name": name, "phone": phone, "value": value}))
}

func boardNames(t *testing.T, c *client) string {
	t.Helper()
	out := []string{}
	for _, d := range dataList(want(t, c, 200, "GET", "/crm/deals", nil)) {
		out = append(out, d.(map[string]any)["customer"].(string))
	}
	return strings.Join(out, ",")
}

func bell(t *testing.T, c *client, query, typ string) int {
	t.Helper()
	n := 0
	for _, x := range dataList(want(t, c, 200, "GET", "/notifications"+query, nil)) {
		if x.(map[string]any)["type"] == typ {
			n++
		}
	}
	return n
}

// A seller's day: add, plan, call, move, win; and what goes wrong on the way.
func TestIntegrationCRMDealFlow(t *testing.T) {
	s := newSales(t)
	rec := &whRecorder{}
	recv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rec.mu.Lock()
		defer rec.mu.Unlock()
		rec.reqs = append(rec.reqs, whReq{event: r.Header.Get("X-Lark-Event")})
	}))
	defer recv.Close()
	want(t, s.alice, 201, "POST", "/integrations/webhooks", map[string]any{"url": recv.URL,
		"event_types": []string{"deal.created", "deal.stage_changed", "deal.won", "deal.lost"}})
	d := add(t, s.an, "Công ty Minh An", "0903 118 224", 45000000)
	id := d["id"].(string)
	path := "/crm/deals/" + id
	if d["owner_id"] != s.anID || d["stage_id"] != s.stage(0) || d["can_edit"] != true {
		t.Fatalf("new deal %v", d)
	}

	// The same number written another way is a duplicate, unless forced. Bình learns who has it, not more.
	resp, body := s.binh.do("POST", "/crm/customers", map[string]any{"name": "Minh An 2", "phone": "+84 903.118.224"})
	f, _ := body["error"].(map[string]any)["fields"].(map[string]any)
	if resp.StatusCode != 409 || errCode(body) != "DUPLICATE_PHONE" || f["owner_name"] != "An" || f["name"] != "" || f["deal_id"] != "" {
		t.Fatalf("duplicate: %d %v", resp.StatusCode, body)
	}
	want(t, s.an, 422, "POST", "/crm/customers", map[string]any{"name": "Số ngắn", "phone": "123"})
	var wg sync.WaitGroup
	codes := make([]int, 6)
	for i := range codes {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, _ := s.an.do("POST", "/crm/customers", map[string]any{"name": fmt.Sprint("Đua ", i), "phone": "0911222333"})
			codes[i] = r.StatusCode
		}()
	}
	wg.Wait()
	if n := strings.Count(fmt.Sprint(codes), "200"); n != 1 {
		t.Fatalf("same number added at once: %v", codes)
	}

	// Pressing "add" twice with one idempotency key creates one customer.
	for range 2 {
		req, _ := http.NewRequest("POST", s.srv.URL+"/api/v1/crm/customers", strings.NewReader(`{"name":"Một lần"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Workspace-Id", s.ws)
		req.Header.Set("Idempotency-Key", "crm-once")
		r, err := (&http.Client{Jar: s.an.jar}).Do(req)
		if err != nil || r.StatusCode != 200 {
			t.Fatalf("idempotent add: %v %v", err, r)
		}
		_ = r.Body.Close()
	}
	if n := strings.Count(boardNames(t, s.an), "Một lần"); n != 1 {
		t.Fatalf("one press made %d customers", n)
	}

	// Plan, call, plan again.
	today := time.Now().UTC().Add(7 * time.Hour).Format("2006-01-02")
	p := dataMap(want(t, s.an, 200, "POST", path+"/tasks", map[string]any{"title": "Gọi lại", "due_on": today}))
	if next := p["deal"].(map[string]any)["next"].(map[string]any); next["title"] != "Gọi lại" || next["due_on"] != today {
		t.Fatalf("next %v", next)
	}
	p = dataMap(want(t, s.an, 200, "POST", path+"/calls", map[string]any{"result": "callback", "note": "bận họp",
		"next": map[string]any{"title": "Gọi lần hai", "due_on": "2030-01-02", "due_time": "09:30"}}))
	if tasks := p["tasks"].([]any); len(tasks) != 1 || tasks[0].(map[string]any)["title"] != "Gọi lần hai" || tasks[0].(map[string]any)["due_time"] != "09:30" {
		t.Fatalf("after the call: %v", tasks)
	}
	if a := p["activities"].([]any)[0].(map[string]any); a["kind"] != "call" || !strings.Contains(a["body"].(string), "bận họp") {
		t.Fatalf("log %v", a)
	}
	want(t, s.an, 422, "POST", path+"/tasks", map[string]any{"title": "x", "due_on": "2026-13-40"})

	// An appointment lands in the calendar and becomes a task.
	p = dataMap(want(t, s.an, 200, "POST", path+"/meetings", map[string]any{"title": "Demo", "location": "12 Lý Thường Kiệt", "on": "2030-01-01", "at": "14:00", "minutes": 60}))
	if len(p["tasks"].([]any)) != 2 {
		t.Fatalf("tasks after booking %v", p["tasks"])
	}
	var booked int
	_ = s.db.QueryRow(context.Background(), `SELECT count(*) FROM calendar_events WHERE title='Demo, Công ty Minh An'`).Scan(&booked)
	if booked != 1 {
		t.Fatalf("calendar has %d", booked)
	}

	// Two people drag the same card: one wins, the other hears about it.
	d = p["deal"].(map[string]any)
	v := d["version"]
	var a, b *http.Response
	wg.Add(2)
	go func() {
		defer wg.Done()
		a, _ = s.an.do("POST", path+"/move", map[string]any{"version": v, "stage_id": s.stage(1)})
	}()
	go func() {
		defer wg.Done()
		b, _ = s.lead.do("POST", path+"/move", map[string]any{"version": v, "stage_id": s.stage(2)})
	}()
	wg.Wait()
	if a.StatusCode+b.StatusCode != 200+409 {
		t.Fatalf("both dragged: %d %d", a.StatusCode, b.StatusCode)
	}

	// Win it, then undo by moving back.
	d = dataMap(want(t, s.an, 200, "GET", path, nil))["deal"].(map[string]any)
	d = dataMap(want(t, s.an, 200, "POST", path+"/move", map[string]any{"version": d["version"], "stage_id": s.stage(4)}))
	if d["won_at"] == nil {
		t.Fatal("not won")
	}
	sum := dataMap(want(t, s.an, 200, "GET", "/crm/summary", nil))
	if sum["won"].(float64) != 45000000 || sum["won_count"].(float64) != 1 {
		t.Fatalf("summary %v", sum)
	}
	// The people who answer for the seller hear about it and see what today added; colleagues do not.
	for name, c := range map[string]*client{"lead": s.lead, "owner": s.alice} {
		sum := dataMap(want(t, c, 200, "GET", "/crm/summary", nil))
		if recent := sum["recent_won"].([]any); sum["won_today"].(float64) != 45000000 || len(recent) != 1 || recent[0].(map[string]any)["id"] != d["id"] {
			t.Fatalf("%s: today %v, recent %v", name, sum["won_today"], recent)
		}
		if n := bell(t, c, "", "crm.won"); n != 1 {
			t.Fatalf("%s got %d notes about the won deal", name, n)
		}
	}
	if bell(t, s.an, "", "crm.won")+bell(t, s.binh, "", "crm.won") != 0 {
		t.Fatal("a seller was told about the won deal")
	}
	d = dataMap(want(t, s.an, 200, "POST", path+"/move", map[string]any{"version": d["version"], "stage_id": s.stage(3)}))
	if d["won_at"] != nil {
		t.Fatal("still won after moving back")
	}

	// Lose it with a reason and a date to try again; reopen. Undoing brings the old plan back.
	want(t, s.an, 200, "POST", path+"/tasks", map[string]any{"title": "Gửi lại giá", "due_on": "2029-12-30"})
	want(t, s.an, 422, "POST", path+"/lose", map[string]any{"version": d["version"], "reason": "vì thế"})
	d = dataMap(want(t, s.an, 200, "POST", path+"/lose", map[string]any{"version": d["version"], "reason": "Giá cao", "follow_up": "2030-03-01"}))
	if d["lost_reason"] != "Giá cao" || d["next"].(map[string]any)["due_on"] != "2030-03-01" || strings.Contains(boardNames(t, s.an), "Minh An") {
		t.Fatalf("lost %v", d)
	}
	want(t, s.an, 409, "POST", path+"/move", map[string]any{"version": d["version"], "stage_id": s.stage(1)})
	d = dataMap(want(t, s.an, 200, "POST", path+"/reopen", map[string]any{"version": d["version"]}))
	if d["lost_at"] != nil || d["stage_id"] != s.stage(3) || d["next"].(map[string]any)["title"] != "Gửi lại giá" {
		t.Fatalf("reopened %v", d)
	}
	d = dataMap(want(t, s.an, 200, "PATCH", path, map[string]any{"version": d["version"], "value": 50000000, "expected_close": "2030-05-01"}))
	if d["value"].(float64) != 50000000 || d["expected_close"] != "2030-05-01" {
		t.Fatalf("patched %v", d)
	}

	// Every step reached the webhook, through the outbox.
	for _, typ := range []string{"deal.created", "deal.stage_changed", "deal.won", "deal.lost"} {
		deadline := time.Now().Add(5 * time.Second)
		for !rec.saw(typ) && time.Now().Before(deadline) {
			time.Sleep(50 * time.Millisecond)
		}
		if !rec.saw(typ) {
			t.Errorf("no %s webhook", typ)
		}
	}
}

func (w *whRecorder) saw(typ string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return slices.ContainsFunc(w.reqs, func(r whReq) bool { return r.event == typ })
}

// Cards keep the order people drag them into, also after many moves to the same gap.
func TestIntegrationCRMOrder(t *testing.T) {
	s := newSales(t)
	ids := map[string]string{}
	for _, n := range []string{"C", "B", "A"} {
		ids[n] = add(t, s.an, n, "", 0)["id"].(string)
	}
	if got := boardNames(t, s.an); got != "A,B,C" {
		t.Fatalf("newest first: %s", got)
	}
	ver := map[string]int{"A": 1, "B": 1, "C": 1}
	move := func(n string, in map[string]any) {
		in["version"], in["stage_id"] = ver[n], s.stage(0)
		ver[n] = int(dataMap(want(t, s.an, 200, "POST", "/crm/deals/"+ids[n]+"/move", in))["version"].(float64))
	}
	move("C", map[string]any{"before_id": ids["B"]})
	if got := boardNames(t, s.an); got != "A,C,B" {
		t.Fatalf("C above B: %s", got)
	}
	move("A", map[string]any{})
	if got := boardNames(t, s.an); got != "C,B,A" {
		t.Fatalf("A last: %s", got)
	}
	move("A", map[string]any{"top": true})
	for i := range 60 { // halves the gap each time
		if i%2 == 0 {
			move("C", map[string]any{"before_id": ids["B"]})
			move("A", map[string]any{"before_id": ids["B"]})
		} else {
			move("C", map[string]any{"before_id": ids["B"]})
		}
	}
	move("A", map[string]any{"top": true})
	if got := boardNames(t, s.an); got != "A,C,B" {
		t.Fatalf("after many moves: %s", got)
	}
}

// Handing over, days off, leaving, the trash, search, import and export.
func TestIntegrationCRMTeamWork(t *testing.T) {
	s := newSales(t)
	ctx := context.Background()
	d := add(t, s.an, "Điện máy Hoa Sen", "0905000111", 10)
	cid, id := d["customer_id"].(string), d["id"].(string)
	add(t, s.an, "Phú Cường", "0905000222", 20)

	// Search ignores accents and case, in both directions, and finds the last digits of a number.
	for _, q := range []string{"dien may", "ĐIỆN MÁY", "hoa sen", "000111", "%2B84905000111"} {
		if l := dataList(want(t, s.an, 200, "GET", "/crm/search?q="+strings.ReplaceAll(q, " ", "%20"), nil)); len(l) != 1 {
			t.Errorf("search %q found %d", q, len(l))
		}
	}
	if l := dataList(want(t, s.an, 200, "GET", "/crm/search?q=%25%25", nil)); len(l) != 0 {
		t.Errorf("a wildcard matched %d", len(l))
	}

	// An is away today: the lead hands the due tasks to Bình, who then sees that customer until done.
	today := time.Now().UTC().Add(7 * time.Hour).Format("2006-01-02")
	want(t, s.an, 200, "POST", "/crm/deals/"+id+"/tasks", map[string]any{"title": "Gọi", "due_on": today})
	want(t, s.binh, 404, "GET", "/crm/deals/"+id, nil)
	want(t, s.binh, 403, "POST", "/crm/tasks/hand-over", map[string]any{"from": s.anID, "to": s.binhID})
	if n := dataMap(want(t, s.lead, 200, "POST", "/crm/tasks/hand-over", map[string]any{"from": s.anID, "to": s.binhID}))["moved"]; n.(float64) != 1 {
		t.Fatalf("moved %v tasks", n)
	}
	if bell(t, s.binh, "?box=do", "crm.assigned") != 1 || bell(t, s.binh, "?box=fyi", "crm.assigned") != 0 {
		t.Fatal("the hand-over is not under 'needs me'")
	}
	page := dataMap(want(t, s.binh, 200, "GET", "/crm/deals/"+id, nil))
	if page["deal"].(map[string]any)["can_edit"] != false {
		t.Fatal("a stand-in may edit the customer")
	}
	task := page["tasks"].([]any)[0].(map[string]any)["id"].(string)
	want(t, s.binh, 200, "POST", "/crm/tasks/"+task+"/done", nil)
	want(t, s.binh, 404, "GET", "/crm/deals/"+id, nil)

	// A due task reminds its owner once (the workspace hour is moved to be in the past or now).
	if _, err := s.db.Exec(ctx, `INSERT INTO crm_tasks (id, tenant_id, deal_id, title, assignee_id, due_on) VALUES ('t-late', $1, $2, 'Gửi mẫu', $3, current_date - 3)`, s.ws, id, s.anID); err != nil {
		t.Fatal(err)
	}
	svc := crm.New(crm.Deps{DB: s.db, Notifier: bellWriter{notifications.New(notifications.Deps{DB: s.db})}})
	svc.Remind(ctx, time.Now())
	svc.Remind(ctx, time.Now())
	if n := bell(t, s.an, "", "crm.task_due"); n != 1 {
		t.Fatalf("reminded %d times", n)
	}
	// The bell shows due work from its current state, so the note itself is in neither list.
	if bell(t, s.an, "?box=do", "crm.task_due")+bell(t, s.an, "?box=fyi", "crm.task_due") != 0 {
		t.Fatal("a due task is listed twice")
	}
	due := func(c *client) (any, any) {
		b, _ := dataMap(want(t, c, 200, "GET", "/home", nil))["customers"].(map[string]any)
		return b["count"], b["overdue"]
	}
	if n, late := due(s.an); n != float64(1) || late != float64(1) {
		t.Fatalf("home says %v due, %v late", n, late)
	}
	if n, _ := due(s.binh); n != float64(0) {
		t.Fatalf("someone else's task is due for Binh: %v", n)
	}

	// Mentions reach only people who may open the deal, and sit under "for your information".
	readers := map[string]bool{}
	for _, p := range dataList(want(t, s.an, 200, "GET", "/crm/deals/"+id+"/readers", nil)) {
		readers[p.(map[string]any)["id"].(string)] = true
	}
	if !readers[s.leadID] || readers[s.binhID] || readers[s.anID] {
		t.Fatalf("wrong people offered for a mention: %v", readers)
	}
	want(t, s.an, 200, "POST", "/crm/deals/"+id+"/notes", map[string]any{"body": "@Nam xem giúp", "mentions": []string{s.leadID, s.binhID}})
	if bell(t, s.lead, "?box=fyi", "crm.mention") != 1 || bell(t, s.binh, "", "crm.mention") != 0 {
		t.Fatal("mention went to the wrong people")
	}

	// Someone holding customers cannot be suspended or removed before they are handed over.
	if resp, body := s.alice.do("POST", "/admin/members/"+s.anID+"/suspend", nil); resp.StatusCode != 409 || errCode(body) != "HAS_CUSTOMERS" {
		t.Fatalf("suspended someone with customers: %d %v", resp.StatusCode, body)
	}
	if resp, body := s.alice.do("DELETE", "/workspaces/"+s.ws+"/members/"+s.anID, nil); resp.StatusCode != 409 || errCode(body) != "HAS_CUSTOMERS" {
		t.Fatalf("removed someone with customers: %d %v", resp.StatusCode, body)
	}
	want(t, s.alice, 409, "PUT", "/crm/roles/"+s.anID, map[string]any{"role": ""})

	// Hand a customer over: the open deal follows, the seller loses sight of it, the log stays.
	want(t, s.an, 403, "POST", "/crm/assign", map[string]any{"customer_ids": []string{cid}, "owner_id": s.binhID})
	want(t, s.lead, 403, "POST", "/crm/assign", map[string]any{"customer_ids": []string{cid}, "owner_id": s.bobID})
	want(t, s.lead, 200, "POST", "/crm/assign", map[string]any{"customer_ids": []string{cid}, "owner_id": s.binhID})
	want(t, s.an, 404, "GET", "/crm/deals/"+id, nil)
	page = dataMap(want(t, s.binh, 200, "GET", "/crm/deals/"+id, nil))
	if page["deal"].(map[string]any)["owner_id"] != s.binhID || len(page["activities"].([]any)) < 4 {
		t.Fatalf("after hand-over %v", page["deal"])
	}

	// Unassigned customers: the lead sees them, sellers do not.
	want(t, s.lead, 200, "POST", "/crm/customers", map[string]any{"name": "Khách web", "owner_id": "none"})
	want(t, s.an, 403, "POST", "/crm/customers", map[string]any{"name": "x", "owner_id": "none"})
	if !strings.Contains(boardNames(t, s.lead), "Khách web") || strings.Contains(boardNames(t, s.an), "Khách web") {
		t.Fatal("unassigned customer visibility")
	}

	// Trash and back.
	want(t, s.binh, 403, "DELETE", "/crm/customers/"+cid, nil)
	want(t, s.alice, 204, "DELETE", "/crm/customers/"+cid, nil)
	want(t, s.binh, 404, "GET", "/crm/deals/"+id, nil)
	if l := dataList(want(t, s.alice, 200, "GET", "/crm/trash", nil)); len(l) != 1 {
		t.Fatalf("trash %v", l)
	}
	want(t, s.alice, 204, "POST", "/crm/customers/"+cid+"/restore", nil)
	want(t, s.binh, 200, "GET", "/crm/deals/"+id, nil)

	// Import: preview first, then only the good rows.
	rows := []map[string]any{{"name": "Mới 1", "phone": "0777000001"}, {"name": "", "phone": "0777000002"},
		{"name": "Trùng tệp", "phone": "+84777000001"}, {"name": "Trùng Lạc", "phone": "0905000222"}}
	res := dataMap(want(t, s.an, 200, "POST", "/crm/import", map[string]any{"rows": rows, "dry_run": true}))
	got := ""
	for _, l := range res["rows"].([]any) {
		got += l.(map[string]any)["status"].(string) + " "
	}
	if got != "new error duplicate duplicate " || strings.Contains(boardNames(t, s.an), "Mới 1") {
		t.Fatalf("preview %q", got)
	}
	if n := dataMap(want(t, s.an, 200, "POST", "/crm/import", map[string]any{"rows": rows}))["created"]; n.(float64) != 1 {
		t.Fatalf("created %v", n)
	}
}

// bellWriter writes reminders the way the server's notifier does.
type bellWriter struct{ svc *notifications.Service }

func (b bellWriter) Notify(ctx context.Context, tid string, users []string, key, typ, title, body, dealID string, quiet bool) error {
	return b.svc.Notify(ctx, notifications.Note{TenantID: tid, UserIDs: users, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "crm_deal", ResourceID: dealID, Quiet: quiet})
}
