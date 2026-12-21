package tests

import (
	"context"
	"encoding/base64"
	"testing"
)

// treeHas reports whether an item id is listed in a folder of the documents tree for c.
func treeHas(c *client, folder, id string) bool {
	_, body := c.do("GET", "/doc-tree?folder_id="+folder, nil)
	d, ok := body["data"].(map[string]any)
	if !ok {
		return false
	}
	for _, it := range d["items"].([]any) {
		if it.(map[string]any)["id"] == id {
			return true
		}
	}
	return false
}

func searchHits(c *client, q string) int {
	_, b := c.do("GET", "/search?q="+q, nil)
	l, _ := b["data"].([]any)
	return len(l)
}

// Stage 3: one tree, four levels inherited from folders, restricted folders that admins cannot
// open, deny wins, and search and file downloads follow the same rule.
func TestIntegrationDocTreeAccess(t *testing.T) {
	srv, spy, pool := setup(t)
	alice, bob, wsID, _, bobID := seedWorkspace(t, srv, spy) // alice owns the company
	carol, carolID := join(t, srv, spy, alice, wsID, "carol@chat.io", "MEMBER")
	dan, danID := join(t, srv, spy, alice, wsID, "dan@chat.io", "MEMBER")
	id := func(body map[string]any) string { return dataMap(body)["id"].(string) }

	// Bob builds a folder with a document and a file in it.
	folder := id(want(t, bob, 201, "POST", "/files/folders", map[string]any{"name": "Nhân sự"}))
	doc := id(want(t, bob, 201, "POST", "/documents", map[string]any{"title": "Bảng lương", "folder_id": folder}))
	want(t, bob, 204, "PUT", "/documents/"+doc+"/content", map[string]any{"text": "mamatluong thưởng quý"})
	file := upload(t, bob, "hd.txt", map[string]any{"folder_id": folder})
	sub := id(want(t, bob, 201, "POST", "/documents", map[string]any{"title": "Trang con", "parent_id": doc}))

	// Open to the company by default: listed, searchable, members edit, nobody else manages.
	if !treeHas(carol, "", folder) || !treeHas(carol, folder, doc) || !treeHas(carol, folder, file) || !treeHas(carol, folder, sub) {
		t.Fatal("a company folder and its contents must be listed for colleagues")
	}
	if dataMap(want(t, carol, 200, "GET", "/documents/"+doc, nil))["my_access"] != "edit" {
		t.Error("a member edits a company document")
	}
	want(t, carol, 403, "POST", "/doc-tree/document/"+doc+"/trash", nil)
	want(t, carol, 403, "PUT", "/doc-tree/folder/"+folder+"/visibility", map[string]any{"visibility": "private"})

	// Restrict the folder: everything inside closes, the company owner included.
	want(t, bob, 204, "PUT", "/doc-tree/folder/"+folder+"/visibility", map[string]any{"visibility": "private"})
	for who, c := range map[string]*client{"colleague": carol, "company owner": alice} {
		if treeHas(c, "", folder) {
			t.Errorf("%s still sees a restricted folder", who)
		}
		want(t, c, 404, "GET", "/doc-tree?folder_id="+folder, nil)
		want(t, c, 404, "GET", "/documents/"+doc, nil)
		want(t, c, 404, "GET", "/documents/"+sub, nil)
		want(t, c, 404, "GET", "/files/"+file, nil)
		want(t, c, 404, "POST", "/documents/"+doc+"/collab-token", nil)
		if inDrive(c, "?q=hd", file) {
			t.Errorf("%s finds a restricted file in Drive search", who)
		}
		if searchHits(c, "mamatluong") != 0 {
			t.Errorf("%s finds a restricted document through search", who)
		}
	}
	if searchHits(bob, "mamatluong") != 1 {
		t.Fatal("the owner must still find his document")
	}

	// Each level, granted on the folder, reaches the document and the file inside it.
	levels := []struct {
		level            string
		canEdit, canMove bool
	}{{"view", false, false}, {"comment", false, false}, {"edit", true, false}, {"manage", true, true}}
	for _, l := range levels {
		want(t, bob, 204, "PUT", "/doc-tree/folder/"+folder+"/access", map[string]any{"subject_type": "user", "subject_id": carolID, "level": l.level})
		if got := dataMap(want(t, carol, 200, "GET", "/documents/"+sub, nil))["my_access"]; got != l.level {
			t.Errorf("level %s on the folder gives %v on a page inside it", l.level, got)
		}
		want(t, carol, 200, "GET", "/files/"+file, nil)
		if searchHits(carol, "mamatluong") != 1 {
			t.Errorf("level %s: an inherited reader must find the document", l.level)
		}
		tok := dataMap(want(t, carol, 200, "POST", "/documents/"+doc+"/collab-token", nil))["token"].(string)
		if c := dataMap(want(t, carol, 200, "POST", "/internal/collab/verify", map[string]any{"token": tok})); c["can_write"] != l.canEdit {
			t.Errorf("level %s: can_write = %v", l.level, c["can_write"])
		}
		code := 403
		if l.canMove {
			code = 204
		}
		want(t, carol, code, "PUT", "/doc-tree/document/"+doc+"/visibility", map[string]any{"visibility": "private"})
		if l.canEdit {
			want(t, carol, 200, "GET", "/documents/"+doc+"/versions", nil)
		} else {
			want(t, carol, 403, "GET", "/documents/"+doc+"/versions", nil)
		}
	}

	// Removing the grant ends access at once, an open editor included.
	tok := dataMap(want(t, carol, 200, "POST", "/documents/"+doc+"/collab-token", nil))["token"].(string)
	want(t, bob, 204, "PUT", "/doc-tree/folder/"+folder+"/access", map[string]any{"subject_type": "user", "subject_id": carolID, "level": ""})
	want(t, carol, 404, "GET", "/documents/"+doc, nil)
	want(t, carol, 404, "POST", "/internal/collab/verify", map[string]any{"token": tok})

	// A department share reaches its members; a deny on the folder beats it.
	dept := id(want(t, alice, 201, "POST", "/workspaces/"+wsID+"/departments", map[string]any{"name": "Kế toán"}))
	want(t, alice, 204, "POST", "/workspaces/"+wsID+"/departments/"+dept+"/members", map[string]any{"user_id": danID})
	want(t, bob, 204, "PUT", "/doc-tree/folder/"+folder+"/access", map[string]any{"subject_type": "department", "subject_id": dept, "level": "view"})
	want(t, dan, 200, "GET", "/documents/"+doc, nil)
	want(t, carol, 404, "GET", "/documents/"+doc, nil)
	if _, err := pool.Exec(context.Background(), `INSERT INTO resource_permissions
		(id, tenant_id, subject_type, subject_id, resource_type, resource_id, action, effect)
		VALUES ('deny-dan', $1, 'user', $2, 'drive_folder', $3, 'view', 'deny')`, wsID, danID, folder); err != nil {
		t.Fatal(err)
	}
	want(t, dan, 404, "GET", "/documents/"+doc, nil)
	want(t, dan, 404, "GET", "/files/"+file, nil)
	if searchHits(dan, "mamatluong") != 0 {
		t.Error("a denied user still finds the document")
	}
	// Sharing with someone outside the company is refused.
	want(t, bob, 422, "PUT", "/doc-tree/folder/"+folder+"/access", map[string]any{"subject_type": "user", "subject_id": "nobody", "level": "view"})
	acc := dataMap(want(t, bob, 200, "GET", "/doc-tree/document/"+sub+"/access", nil))
	if len(acc["grants"].([]any)) == 0 || acc["restricted_above"] != true {
		t.Errorf("the share sheet must show grants inherited from above: %#v", acc)
	}
	_ = bobID
}

// Moving, the trash with restore and permanent delete, and version history.
func TestIntegrationDocTreeMoveTrashVersions(t *testing.T) {
	srv, spy, pool := setup(t)
	alice, bob, wsID, _, _ := seedWorkspace(t, srv, spy)
	carol, _ := join(t, srv, spy, alice, wsID, "carol@chat.io", "MEMBER")
	id := func(body map[string]any) string { return dataMap(body)["id"].(string) }

	a := id(want(t, bob, 201, "POST", "/files/folders", map[string]any{"name": "A"}))
	b := id(want(t, bob, 201, "POST", "/files/folders", map[string]any{"name": "B", "parent_id": a}))
	doc := id(want(t, bob, 201, "POST", "/documents", map[string]any{"title": "Quy trình"}))

	// Move: the item's manager, into a folder they may edit; never into itself.
	want(t, carol, 403, "POST", "/doc-tree/document/"+doc+"/move", map[string]any{"folder_id": b})
	want(t, bob, 204, "POST", "/doc-tree/document/"+doc+"/move", map[string]any{"folder_id": b})
	if !treeHas(bob, b, doc) || treeHas(bob, "", doc) {
		t.Fatal("a moved document must list in its new folder only")
	}
	want(t, bob, 422, "POST", "/doc-tree/folder/"+a+"/move", map[string]any{"folder_id": b})
	mine := id(want(t, carol, 201, "POST", "/files/folders", map[string]any{"name": "Của Carol"}))
	want(t, carol, 204, "PUT", "/doc-tree/folder/"+mine+"/visibility", map[string]any{"visibility": "private"})
	want(t, bob, 404, "POST", "/doc-tree/document/"+doc+"/move", map[string]any{"folder_id": mine})

	// Trash: hidden from the tree, inside closes too, restore brings it back.
	want(t, carol, 403, "POST", "/doc-tree/folder/"+a+"/trash", nil)
	want(t, bob, 409, "DELETE", "/doc-tree/folder/"+a, nil)
	want(t, bob, 204, "POST", "/doc-tree/folder/"+a+"/trash", nil)
	if treeHas(bob, "", a) {
		t.Error("a trashed folder is still listed")
	}
	want(t, bob, 404, "GET", "/documents/"+doc, nil)
	trash := dataMap(want(t, bob, 200, "GET", "/doc-tree/trash", nil))["items"].([]any)
	if len(trash) != 1 || trash[0].(map[string]any)["id"] != a {
		t.Fatalf("trash = %#v, want only the folder", trash)
	}
	if len(dataMap(want(t, carol, 200, "GET", "/doc-tree/trash", nil))["items"].([]any)) != 0 {
		t.Error("someone else's trash must not show")
	}
	want(t, bob, 204, "POST", "/doc-tree/folder/"+a+"/restore", nil)
	want(t, bob, 200, "GET", "/documents/"+doc, nil)

	// Permanent delete: only from the trash; older than 30 days goes by itself.
	want(t, bob, 204, "DELETE", "/documents/"+doc, nil) // the old delete call trashes too
	want(t, bob, 204, "DELETE", "/doc-tree/document/"+doc, nil)
	want(t, bob, 404, "GET", "/documents/"+doc, nil)
	want(t, bob, 204, "POST", "/doc-tree/folder/"+b+"/trash", nil)
	if _, err := pool.Exec(context.Background(), `UPDATE drive_folders SET trashed_at = now() - interval '31 days' WHERE id = $1`, b); err != nil {
		t.Fatal(err)
	}
	if n := len(dataMap(want(t, bob, 200, "GET", "/doc-tree/trash", nil))["items"].([]any)); n != 0 {
		t.Errorf("an item 31 days in the trash is still there (%d)", n)
	}
	want(t, bob, 404, "GET", "/doc-tree?folder_id="+b, nil)

	// Versions: every save with a Yjs state is a version; editors read them back.
	v := id(want(t, bob, 201, "POST", "/documents", map[string]any{"title": "Có phiên bản"}))
	for _, s := range []string{"ban-mot", "ban-hai"} {
		want(t, bob, 204, "PUT", "/documents/"+v+"/content", map[string]any{"text": s, "ydoc_state_b64": base64.StdEncoding.EncodeToString([]byte(s))})
	}
	list := dataList(want(t, carol, 200, "GET", "/documents/"+v+"/versions", nil))
	if len(list) != 2 {
		t.Fatalf("versions = %d, want 2", len(list))
	}
	oldest := list[1].(map[string]any)
	if oldest["saved_by_name"] != "Bob" {
		t.Errorf("a version must say who saved it: %#v", oldest)
	}
	st := dataMap(want(t, carol, 200, "GET", "/documents/"+v+"/versions/"+oldest["id"].(string), nil))
	if raw, _ := base64.StdEncoding.DecodeString(st["ydoc_state_b64"].(string)); string(raw) != "ban-mot" {
		t.Errorf("the oldest version holds %q, want ban-mot", raw)
	}
	want(t, carol, 404, "GET", "/documents/"+v+"/versions/nope", nil)
}
