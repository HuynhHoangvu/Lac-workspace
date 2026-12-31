package tests

import (
	"context"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/redis/go-redis/v9"
)

// What each role sees under each policy, checked on the list, one page, search, summary and export
// together: they must never disagree.
func TestIntegrationCRMWhoSeesWhat(t *testing.T) {
	s := newSales(t)
	// More people than one address may register in a while: forget the counter in between.
	rdb := redis.NewClient(&redis.Options{Addr: os.Getenv("LARK_TEST_REDIS_ADDR")})
	defer func() { _ = rdb.Close() }()
	rdb.FlushDB(context.Background())
	guest, _ := join(t, s.srv, s.spy, s.alice, s.ws, "guest@chat.io", "GUEST")
	admin, _ := join(t, s.srv, s.spy, s.alice, s.ws, "admin@chat.io", "ADMIN")
	view, viewID := addMember(t, s.srv, s.spy, s.alice, "view@chat.io", "Vy")
	other, otherID := addMember(t, s.srv, s.spy, s.alice, "other@chat.io", "Oanh") // sells, in another department
	want(t, s.alice, 204, "PUT", "/crm/roles/"+viewID, map[string]any{"role": "viewer"})
	want(t, s.alice, 204, "PUT", "/crm/roles/"+otherID, map[string]any{"role": "seller"})
	depts := dataList(want(t, s.alice, 200, "GET", "/workspaces/"+s.ws+"/departments", nil))
	want(t, s.alice, 204, "POST", "/workspaces/"+s.ws+"/departments/"+depts[0].(map[string]any)["id"].(string)+"/members", map[string]any{"user_id": viewID})

	deals := map[string]string{
		"an":    add(t, s.an, "Khách an", "0901000001", 1)["id"].(string),
		"binh":  add(t, s.binh, "Khách binh", "0901000002", 10)["id"].(string),
		"other": add(t, other, "Khách other", "0901000003", 100)["id"].(string),
		"none": dataMap(want(t, s.lead, 200, "POST", "/crm/customers",
			map[string]any{"name": "Khách none", "owner_id": "none", "phone": "0901000004", "value": 1000}))["id"].(string),
	}
	people := map[string]*client{"owner": s.alice, "admin": admin, "lead": s.lead, "an": s.an, "viewer": view, "other": other, "bob": s.bob, "guest": guest}

	check := func(when string, expect map[string]string) {
		t.Helper()
		for who, list := range expect {
			c := people[who]
			may := strings.Fields(list)
			resp, body := c.do("GET", "/crm/deals", nil)
			if list == "-" { // no role at all
				if resp.StatusCode != 403 {
					t.Errorf("%s: %s opens the board: %d", when, who, resp.StatusCode)
				}
				for _, p := range []string{"/crm/deals/" + deals["an"], "/crm/search?q=khach", "/crm/summary", "/crm/export", "/crm/trash", "/crm/phone?number=0901000001"} {
					if r, _ := c.do("GET", p, nil); r.StatusCode != 403 {
						t.Errorf("%s: %s GET %s = %d", when, who, p, r.StatusCode)
					}
				}
				continue
			}
			var got []string
			for _, d := range dataList(body) {
				got = append(got, strings.TrimPrefix(d.(map[string]any)["customer"].(string), "Khách "))
			}
			slices.Sort(got)
			slices.Sort(may)
			if !slices.Equal(got, may) {
				t.Errorf("%s: %s sees %v, want %v", when, who, got, may)
			}
			if n := len(dataList(want(t, c, 200, "GET", "/crm/search?q=khach", nil))); n != len(may) {
				t.Errorf("%s: %s finds %d, want %d", when, who, n, len(may))
			}
			for name, id := range deals {
				code := 404
				if slices.Contains(may, name) {
					code = 200
				}
				if r, _ := c.do("GET", "/crm/deals/"+id, nil); r.StatusCode != code {
					t.Errorf("%s: %s opens %s: %d, want %d", when, who, name, r.StatusCode, code)
				}
			}
		}
	}
	policy := func(c *client, code int, change map[string]any) map[string]any {
		t.Helper()
		p := dataMap(want(t, s.alice, 200, "GET", "/crm/policy", nil))
		for k, v := range change {
			p[k] = v
		}
		return want(t, c, code, "PUT", "/crm/policy", map[string]any{"policy": p})
	}
	const all = "an binh other none"

	check("default", map[string]string{"owner": all, "admin": all, "lead": "an binh none", "an": "an", "viewer": "an binh", "other": "other", "bob": "-", "guest": "-"})
	policy(admin, 200, map[string]any{"see": "dept"})
	check("dept", map[string]string{"owner": all, "lead": "an binh none", "an": "an binh", "viewer": "an binh", "other": "other", "bob": "-"})
	policy(admin, 200, map[string]any{"see": "all"})
	check("all", map[string]string{"lead": all, "an": all, "viewer": all, "other": all, "bob": "-", "guest": "-"})

	// Seeing is not editing, and a seller's figures stay their own.
	want(t, s.an, 403, "PATCH", "/crm/deals/"+deals["binh"], map[string]any{"version": 1, "value": 5})
	want(t, s.an, 403, "POST", "/crm/deals/"+deals["binh"]+"/lose", map[string]any{"version": 1, "reason": "Giá cao"})
	want(t, view, 403, "POST", "/crm/deals/"+deals["an"]+"/notes", map[string]any{"body": "x"})
	want(t, view, 403, "POST", "/crm/customers", map[string]any{"name": "x"})
	want(t, s.lead, 403, "PATCH", "/crm/deals/"+deals["other"], map[string]any{"version": 1, "value": 5})
	if v := dataMap(want(t, s.an, 200, "GET", "/crm/summary", nil))["open_value"]; v.(float64) != 1 {
		t.Errorf("a seller's own figure is %v", v)
	}

	// Viewers get masked numbers everywhere, and cannot probe for the digits.
	phone := func(c *client) string {
		p := dataMap(want(t, c, 200, "GET", "/crm/deals/"+deals["an"], nil))
		a, b := p["deal"].(map[string]any)["phone"].(string), p["customer"].(map[string]any)["phone"].(string)
		if a != b {
			t.Errorf("deal shows %q, customer shows %q", a, b)
		}
		return a
	}
	if phone(view) != "0901 *** 001" || phone(s.an) != "0901000001" {
		t.Errorf("masking: %q %q", phone(view), phone(s.an))
	}
	if n := len(dataList(want(t, view, 200, "GET", "/crm/search?q=0901000001", nil))); n != 0 {
		t.Error("a viewer finds a customer by a hidden number")
	}
	policy(admin, 200, map[string]any{"mask_phone": false})
	if phone(view) != "0901000001" {
		t.Error("mask off has no effect")
	}

	// An attached file opens for whoever sees the deal, through the deal only.
	fid := upload(t, s.an, "bao-gia.pdf", nil)
	want(t, s.an, 200, "POST", "/crm/deals/"+deals["an"]+"/files", map[string]any{"file_id": fid})
	want(t, other, 422, "POST", "/crm/deals/"+deals["other"]+"/files", map[string]any{"file_id": fid}) // not theirs to share
	want(t, s.lead, 200, "GET", "/crm/deals/"+deals["an"]+"/files/"+fid, nil)
	want(t, s.lead, 404, "GET", "/crm/deals/"+deals["other"]+"/files/"+fid, nil)
	want(t, s.bob, 403, "GET", "/crm/deals/"+deals["an"]+"/files/"+fid, nil)

	// The owner can keep customers from administrators; administrators cannot undo it.
	policy(admin, 403, map[string]any{"admin_sees": false})
	policy(s.alice, 200, map[string]any{"admin_sees": false})
	check("admins off", map[string]string{"owner": all, "admin": "-"})
	policy(admin, 403, map[string]any{"admin_sees": true})
	want(t, admin, 200, "GET", "/crm/roles", nil) // still runs the machinery

	// Export: owner yes, seller never, lead by policy; the file holds what the lead sees.
	export := func(c *client) (int, string) {
		req, _ := http.NewRequest("GET", s.srv.URL+"/api/v1/crm/export", nil)
		req.Header.Set("X-Workspace-Id", s.ws)
		r, err := (&http.Client{Jar: c.jar}).Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = r.Body.Close() }()
		b, _ := io.ReadAll(r.Body)
		return r.StatusCode, string(b)
	}
	policy(s.alice, 200, map[string]any{"see": "own"})
	if c, _ := export(s.lead); c != 403 {
		t.Errorf("lead exports without permission: %d", c)
	}
	policy(s.alice, 200, map[string]any{"lead_export": true, "lead_delete": true})
	if c, f := export(s.lead); c != 200 || strings.Contains(f, "other") || !strings.Contains(f, "0901 000 001") {
		t.Errorf("lead export %d %q", c, f)
	}
	if c, _ := export(s.an); c != 403 {
		t.Errorf("seller exports: %d", c)
	}

	// A dry run changes nothing and says whom it would touch; bad values are refused.
	p := dataMap(want(t, s.alice, 200, "GET", "/crm/policy", nil))
	p["see"] = "all"
	dry := dataMap(want(t, s.alice, 200, "PUT", "/crm/policy", map[string]any{"policy": p, "dry_run": true}))
	if im := dry["impact"].([]any); len(im) != 1 || im[0] != "3 nhân viên bán hàng sẽ thấy khách của cả công ty" {
		t.Errorf("impact %v", im)
	}
	check("after a dry run", map[string]string{"an": "an"})
	policy(s.alice, 422, map[string]any{"see": "everything"})
	policy(s.alice, 422, map[string]any{"idle_days": 0})
	want(t, s.lead, 403, "PUT", "/crm/policy", map[string]any{"policy": p})
	want(t, s.lead, 403, "PUT", "/crm/roles/"+s.leadID, map[string]any{"role": "seller"})

	// The log keeps who changed what, from what to what.
	log := dataList(want(t, s.alice, 200, "GET", "/crm/log", nil))
	found := false
	for _, l := range log {
		m, _ := l.(map[string]any)["metadata"].(map[string]any)
		if m["before"] == "Trưởng nhóm xuất Excel: tắt; Trưởng nhóm xóa khách: tắt" && m["after"] == "Trưởng nhóm xuất Excel: bật; Trưởng nhóm xóa khách: bật" {
			found = true
		}
	}
	if !found {
		t.Errorf("log lacks the change: %v", log)
	}
	rules := dataList(want(t, s.alice, 200, "GET", "/crm/explain/"+s.anID, nil))
	if r := rules[0].(map[string]any); r["detail"] != "Chỉ khách của mình" || r["why"] != "Chính sách Ai xem được khách" {
		t.Errorf("explain %v", r)
	}

	// Another company sees nothing of this one, and cannot write into it.
	rdb.FlushDB(context.Background())
	evil := newClient(t, s.srv.URL)
	registerAndLogin(t, evil, "mallory@evil.io", "Mallory")
	evil.ws = dataMap(want(t, evil, 201, "POST", "/workspaces", map[string]any{"name": "Evil", "slug": "evil-co"}))["id"].(string)
	if n := len(dataList(want(t, evil, 200, "GET", "/crm/deals", nil))); n != 0 {
		t.Errorf("another company sees %d deals", n)
	}
	want(t, evil, 404, "GET", "/crm/deals/"+deals["an"], nil)
	want(t, evil, 404, "POST", "/crm/deals/"+deals["an"]+"/notes", map[string]any{"body": "x"})
	mine := add(t, evil, "Của tôi", "0901000001", 1) // the same number is free in another company
	want(t, evil, 422, "POST", "/crm/deals/"+mine["id"].(string)+"/move", map[string]any{"version": 1, "stage_id": s.stage(1)})
	want(t, evil, 200, "GET", "/crm/me", nil)

	// Switched off, the API is closed too; the data comes back with it.
	setCRM := func(on bool) {
		t.Helper()
		want(t, s.alice, 200, "PATCH", "/admin/settings/products", map[string]any{"products": map[string]any{"crm": on}})
	}
	setCRM(false)
	if r, _ := s.an.do("GET", "/crm/deals", nil); r.StatusCode != 403 && r.StatusCode != 404 {
		t.Errorf("switched off but answers %d", r.StatusCode)
	}
	setCRM(true)
	check("back on", map[string]string{"an": "an"})
}

// Stages: a lead may shape them; a stage with cards needs somewhere to put them.
func TestIntegrationCRMStages(t *testing.T) {
	s := newSales(t)
	want(t, s.an, 403, "PUT", "/crm/stages", map[string]any{"stages": s.stages})
	want(t, s.lead, 403, "POST", "/crm/stages/template", map[string]any{"template": "service"})
	list := dataList(want(t, s.alice, 200, "POST", "/crm/stages/template", map[string]any{"template": "service"}))
	if list[1].(map[string]any)["name"] != "Khảo sát" {
		t.Fatalf("service stages %v", list)
	}
	d := add(t, s.an, "Khách", "", 0)
	want(t, s.alice, 409, "POST", "/crm/stages/template", map[string]any{"template": "goods"})

	in := append([]any{list[0], map[string]any{"name": "Hẹn gặp", "color": "indigo"}}, list[1:]...)
	list = dataList(want(t, s.lead, 200, "PUT", "/crm/stages", map[string]any{"stages": in}))
	if len(list) != 6 || list[1].(map[string]any)["name"] != "Hẹn gặp" {
		t.Fatalf("after adding %v", list)
	}
	want(t, s.lead, 422, "PUT", "/crm/stages", map[string]any{"stages": list[:3]}) // left out stages are not silently dropped
	first, second, won := list[0].(map[string]any)["id"].(string), list[1].(map[string]any)["id"].(string), list[5].(map[string]any)["id"].(string)
	want(t, s.lead, 422, "DELETE", "/crm/stages/"+first+"?move_to="+won, nil)
	want(t, s.lead, 422, "DELETE", "/crm/stages/"+won+"?move_to="+first, nil)
	want(t, s.lead, 200, "DELETE", "/crm/stages/"+first+"?move_to="+second, nil)
	if got := dataMap(want(t, s.an, 200, "GET", "/crm/deals/"+d["id"].(string), nil))["deal"].(map[string]any)["stage_id"]; got != second {
		t.Fatal("the card did not move with its stage")
	}

	// Targets: a lead sets them for their own people only, and the total adds up.
	want(t, s.lead, 204, "PUT", "/crm/targets/"+s.anID, map[string]any{"month": "2030-01", "amount": 100})
	want(t, s.lead, 204, "PUT", "/crm/targets/"+s.binhID, map[string]any{"month": "2030-01", "amount": 50})
	want(t, s.lead, 403, "PUT", "/crm/targets/"+s.bobID, map[string]any{"month": "2030-01", "amount": 50})
	want(t, s.an, 403, "PUT", "/crm/targets/"+s.anID, map[string]any{"month": "2030-01", "amount": 1})
	if v := dataMap(want(t, s.lead, 200, "GET", "/crm/summary?month=2030-01", nil))["target"]; v.(float64) != 150 {
		t.Fatalf("team target %v", v)
	}
}
