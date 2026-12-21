package tests

import (
	"testing"
	"time"
)

// A user of workspace A must not be able to write into objects that belong to workspace B by
// supplying B's ids. Row-level security only checks the new row's own tenant_id, so every
// parent id taken from the URL or body has to be verified in code.
func TestIntegrationCrossTenantParentIDs(t *testing.T) {
	srv, spy, _ := setup(t)
	victim, _, _, _, _ := seedWorkspace(t, srv, spy)

	attacker := newClient(t, srv.URL)
	registerAndLogin(t, attacker, "mallory@evil.io", "Mallory")
	_, body := attacker.do("POST", "/workspaces", map[string]any{"name": "Evil Co", "slug": "evil-co"})
	attacker.ws = dataMap(body)["id"].(string)
	attacker.do("PATCH", "/admin/settings/products", map[string]any{"products": map[string]any{"logistics": true, "webinar": true}})

	create := func(path string, in map[string]any) string {
		resp, body := victim.do("POST", path, in)
		if resp.StatusCode != 200 && resp.StatusCode != 201 {
			t.Fatalf("victim POST %s: %d %#v", path, resp.StatusCode, body)
		}
		return dataMap(body)["id"].(string)
	}
	project := create("/meegle/projects", map[string]any{"name": "Dự án B", "key": "BBB"})
	deck := create("/slides/decks", map[string]any{"title": "Deck B"})
	start := time.Now().Add(24 * time.Hour)
	webinar := create("/webinars/webinars", map[string]any{"title": "Webinar B", "scheduled_start": start, "scheduled_end": start.Add(time.Hour)})
	cycle := create("/okr/cycles", map[string]any{"title": "Q1", "start_date": "2030-01-01", "end_date": "2030-03-31"})
	objective := create("/okr/objectives", map[string]any{"cycle_id": cycle, "title": "Mục tiêu B", "level": "company"})

	attacks := []struct {
		name, path string
		in         map[string]any
	}{
		{"meegle task in foreign project", "/meegle/projects/" + project + "/tasks", map[string]any{"title": "junk"}},
		{"meegle sprint in foreign project", "/meegle/projects/" + project + "/sprints", map[string]any{"name": "junk"}},
		{"slide in foreign deck", "/slides/decks/" + deck + "/slides", map[string]any{"layout": "blank"}},
		{"register to foreign webinar", "/webinars/webinars/" + webinar + "/register", map[string]any{"name": "x", "email": "x@evil.io"}},
		{"question on foreign webinar", "/webinars/webinars/" + webinar + "/qa", map[string]any{"question": "junk?"}},
		{"poll on foreign webinar", "/webinars/webinars/" + webinar + "/polls", map[string]any{"question": "junk?", "options": []string{"a", "b"}}},
		{"key result on foreign objective", "/okr/key-results", map[string]any{"objective_id": objective, "title": "junk", "type": "number"}},
		{"objective in foreign cycle", "/okr/objectives", map[string]any{"cycle_id": cycle, "title": "junk", "level": "company"}},
	}
	for _, a := range attacks {
		resp, body := attacker.do("POST", a.path, a.in)
		if resp.StatusCode == 200 || resp.StatusCode == 201 {
			t.Errorf("CROSS-TENANT WRITE ACCEPTED: %s -> %d %v", a.name, resp.StatusCode, body)
		}
	}
}

// Same attack as above, against the modules that had not been probed yet: docs, base, forms, chat.
func TestIntegrationCrossTenantParentIDsDocsBaseFormsChat(t *testing.T) {
	srv, spy, _ := setup(t)
	victim, _, _, _, victimUserID := seedWorkspace(t, srv, spy)

	attacker := newClient(t, srv.URL)
	registerAndLogin(t, attacker, "mallory@evil.io", "Mallory")
	_, body := attacker.do("POST", "/workspaces", map[string]any{"name": "Evil Co", "slug": "evil-co"})
	attacker.ws = dataMap(body)["id"].(string)
	attacker.do("PATCH", "/admin/settings/products", map[string]any{"products": map[string]any{"logistics": true, "webinar": true}})
	_, me := attacker.do("GET", "/me", nil)
	attackerID := dataMap(me)["id"].(string)

	create := func(path string, in map[string]any) map[string]any {
		resp, body := victim.do("POST", path, in)
		if resp.StatusCode/100 != 2 {
			t.Fatalf("victim POST %s: %d %#v", path, resp.StatusCode, body)
		}
		return dataMap(body)
	}
	space := create("/wiki/spaces", map[string]any{"name": "Nội bộ B"})["id"].(string)
	doc := create("/documents", map[string]any{"title": "Tài liệu B", "space_id": space})["id"].(string)
	base := create("/bases", map[string]any{"name": "Base B"})
	baseID := base["id"].(string)
	table := create("/bases/"+baseID+"/tables", map[string]any{"name": "T"})
	tableID := table["table"].(map[string]any)["id"].(string)
	form := create("/forms", map[string]any{"title": "F B", "status": "published", "settings": map[string]any{"allow_multiple": true}})["id"].(string)
	conv := create("/conversations", map[string]any{"type": "GROUP", "title": "Nhóm B", "member_ids": []string{victimUserID}})["id"].(string)

	attacks := []struct {
		name, method, path string
		in                 map[string]any
	}{
		{"doc inside a foreign space", "POST", "/documents", map[string]any{"title": "x", "space_id": space}},
		{"doc under a foreign parent doc", "POST", "/documents", map[string]any{"title": "x", "parent_id": doc}},
		{"self-grant write on a foreign doc", "POST", "/documents/" + doc + "/permissions", map[string]any{"user_id": attackerID, "action": "write"}},
		{"overwrite a foreign doc's content", "PUT", "/documents/" + doc + "/content", map[string]any{"text": "pwned"}},
		{"table in a foreign base", "POST", "/bases/" + baseID + "/tables", map[string]any{"name": "x"}},
		{"field in a foreign table", "POST", "/tables/" + tableID + "/fields", map[string]any{"name": "x", "type": "TEXT"}},
		{"record in a foreign table", "POST", "/tables/" + tableID + "/records", map[string]any{"data": map[string]any{}}},
		{"response to a foreign form", "POST", "/forms/" + form + "/responses", map[string]any{"answers": map[string]any{}}},
		{"message into a foreign conversation", "POST", "/conversations/" + conv + "/messages", map[string]any{"content": "hi"}},
		{"DM with a foreign user", "POST", "/conversations", map[string]any{"type": "DIRECT", "user_id": victimUserID}},
	}
	for _, a := range attacks {
		resp, body := attacker.do(a.method, a.path, a.in)
		if resp.StatusCode/100 == 2 {
			t.Errorf("CROSS-TENANT ACCESS ACCEPTED: %s -> %d %v", a.name, resp.StatusCode, body)
		}
	}
}
