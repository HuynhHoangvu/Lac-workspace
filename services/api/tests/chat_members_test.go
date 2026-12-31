package tests

import (
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestIntegrationChannelMembersSearchMentions(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, bobID := seedWorkspace(t, srv, spy)
	conv := func(c *client, id string) map[string]any {
		_, body := c.do("GET", "/conversations", nil)
		for _, v := range body["data"].([]any) {
			if m := v.(map[string]any); m["id"] == id {
				return m
			}
		}
		return nil
	}

	// Channels take an admin or a head until the workspace opens them; groups are for everyone.
	want(t, b, 403, "POST", "/conversations", map[string]any{"type": "CHANNEL", "title": "#cua-bob"})
	want(t, b, 201, "POST", "/conversations", map[string]any{"type": "GROUP", "title": "Ăn trưa"})
	want(t, a, 200, "PATCH", "/admin/settings/security", map[string]any{"guest_allowed": true, "invite_domains": []string{}, "members_can_create_channels": true})
	want(t, b, 201, "POST", "/conversations", map[string]any{"type": "CHANNEL", "title": "#cua-bob"})

	_, body := a.do("POST", "/conversations", map[string]any{"type": "CHANNEL", "title": "#du-an"})
	ch := dataMap(body)["id"].(string)
	send := func(c *client, text string, extra map[string]any) (int, string) {
		in := map[string]any{"content": text}
		for k, v := range extra {
			in[k] = v
		}
		r, body := c.do("POST", "/conversations/"+ch+"/messages", in)
		if r.StatusCode != 201 {
			return r.StatusCode, ""
		}
		return 201, dataMap(body)["id"].(string)
	}
	_, first := send(a, "Doanh thu tăng 100% trong quý_4", nil)

	find := func(c *client, q string) int {
		_, body := c.do("GET", "/messages/search?q="+url.QueryEscape(q), nil)
		return len(body["data"].([]any))
	}
	if find(a, "doanh THU") != 1 || find(b, "doanh thu") != 0 {
		t.Fatal("search must find the member's message and hide it from others")
	}
	if find(a, "100% trong quý_") != 1 || find(a, "%%") != 0 {
		t.Fatal("wildcards must be taken literally")
	}

	// Outsiders can not add themselves; a member can add them, and the history is not unread.
	if st := status(b, "POST", "/conversations/"+ch+"/members", map[string]any{"user_ids": []string{bobID}}); st != 404 {
		t.Fatalf("outsider adds himself: %d", st)
	}
	if st := status(a, "POST", "/conversations/"+ch+"/members", map[string]any{"user_ids": []string{bobID}}); st != 204 {
		t.Fatalf("add: %d", st)
	}
	c := conv(b, ch)
	if c == nil || c["unread_count"].(float64) != 1 || !strings.Contains(c["last_message"].(string), "đã thêm") {
		t.Fatalf("bob sees %#v, want only the 'added' line unread", c)
	}
	if find(b, "doanh thu") != 1 {
		t.Fatal("a new member can search the history")
	}

	// A mention reaches someone by name in the notification.
	send(a, "@Bob xem giúp", map[string]any{"mentions": []string{bobID}})
	ok := false
	for i := 0; i < 40 && !ok; i++ {
		_, body := b.do("GET", "/notifications", nil)
		for _, n := range body["data"].([]any) {
			ok = ok || strings.Contains(n.(map[string]any)["title"].(string), "nhắc đến bạn")
		}
		time.Sleep(50 * time.Millisecond)
	}
	if !ok {
		t.Fatal("no mention notification")
	}

	// Nobody edits the "added" line; only the author edits his own; an admin of the channel may delete.
	if st := status(b, "PATCH", "/messages/"+first, map[string]string{"content": "x"}); st != 403 {
		t.Fatalf("edit someone's message: %d", st)
	}
	_, bobs := send(b, "tin của Bob", nil)
	if st := status(a, "DELETE", "/messages/"+bobs, nil); st != 204 {
		t.Fatalf("channel admin deletes: %d", st)
	}
	if st := status(b, "DELETE", "/conversations/"+ch+"/members/me-not-there", nil); st != 403 {
		t.Fatalf("plain member removes someone: %d", st)
	}

	// The creator leaves: Bob takes over and the creator loses access at once.
	_, body = a.do("GET", "/me", nil)
	if st := status(a, "DELETE", "/conversations/"+ch+"/members/"+dataMap(body)["id"].(string), nil); st != 204 {
		t.Fatalf("leave: %d", st)
	}
	if st, _ := send(a, "còn đây", nil); st != 404 {
		t.Fatalf("send after leaving: %d", st)
	}
	_, mine := send(b, "x", nil)
	if st := status(b, "DELETE", "/messages/"+mine, nil); st != 204 || conv(a, ch) != nil {
		t.Fatalf("after handover: %d", st)
	}
}
