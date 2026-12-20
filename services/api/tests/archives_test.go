package tests

import "testing"

func TestIntegrationArchives(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy) // a = OWNER, b = MEMBER

	resp, body := a.do("POST", "/archives", map[string]any{"title": "Giấy phép KD", "category": "phap_ly", "security_level": "confidential", "retention_period": "permanent"})
	if resp.StatusCode != 200 {
		t.Fatalf("create: %d %#v", resp.StatusCode, body)
	}
	rec := dataMap(body)
	if code := rec["record_code"].(string); len(code) < 12 || code[:6] != "HS-PL-" || code[len(code)-3:] != "001" {
		t.Fatalf("code = %v", code)
	}
	_, body = a.do("POST", "/archives", map[string]any{"title": "HĐ 2", "category": "hop_dong", "security_level": "internal"})
	if c := dataMap(body)["record_code"].(string); c[len(c)-3:] != "002" {
		t.Fatalf("second code = %v", c)
	}

	// Member must not see or fetch the confidential record, nor file one.
	_, body = b.do("GET", "/archives", nil)
	if n := len(dataList(body)); n != 1 {
		t.Fatalf("member sees %d records, want 1", n)
	}
	if resp, _ := b.do("GET", "/archives/"+rec["id"].(string), nil); resp.StatusCode != 404 {
		t.Fatalf("member get confidential: %d, want 404", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/archives", map[string]any{"title": "x", "category": "phap_ly", "security_level": "confidential"}); resp.StatusCode != 403 {
		t.Fatalf("member create confidential: %d, want 403", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/archives", map[string]any{"title": "", "category": "bad"}); resp.StatusCode != 422 {
		t.Fatalf("invalid create: %d, want 422", resp.StatusCode)
	}
	if resp, _ := b.do("DELETE", "/archives/"+rec["id"].(string), nil); resp.StatusCode != 403 {
		t.Fatalf("member delete: %d, want 403", resp.StatusCode)
	}

	// Sign once; a second sign must not overwrite the first.
	if resp, body := a.do("POST", "/archives/"+rec["id"].(string)+"/sign", nil); resp.StatusCode != 200 || dataMap(body)["has_digital_signature"] != true {
		t.Fatalf("sign: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := a.do("POST", "/archives/"+rec["id"].(string)+"/sign", nil); resp.StatusCode != 404 {
		t.Fatalf("re-sign: %d, want 404", resp.StatusCode)
	}
	if resp, _ := a.do("DELETE", "/archives/"+rec["id"].(string), nil); resp.StatusCode != 200 {
		t.Fatalf("owner delete: %d", resp.StatusCode)
	}
}
