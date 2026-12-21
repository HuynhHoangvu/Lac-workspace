package automation

import "testing"

func TestDryRun(t *testing.T) {
	steps := []Step{
		{Kind: "condition", Config: []byte(`{"field":"event.status","op":"eq","value":"approved"}`)},
		{Kind: "action", Config: []byte(`{"type":"send_message","conversation_id":"c1","content":"{{event.name}} nghỉ phép"}`)},
		{Kind: "action", Config: []byte(`{"type":"create_record","table_id":"t1","data":{"f1":"{{event.name}}"}}`)},
	}
	r := dryRun(steps, map[string]any{"status": "approved", "name": "Lan"})
	if r.Status != "success" || len(r.Steps) != 3 {
		t.Fatalf("got %+v", r)
	}
	if r.Steps[1].Result != "would_run" || r.Steps[1].Detail != `Gửi tin nhắn vào hội thoại c1: "Lan nghỉ phép"` {
		t.Fatalf("message step: %+v", r.Steps[1])
	}
	if r.Steps[2].Detail != `Tạo bản ghi trong bảng t1: {"f1":"Lan"}` {
		t.Fatalf("record step: %+v", r.Steps[2])
	}

	if r := dryRun(steps, map[string]any{"status": "rejected"}); r.Status != "skipped" || len(r.Steps) != 1 || r.Steps[0].Result != "not_met" {
		t.Fatalf("condition should stop the run: %+v", r)
	}
	if r := dryRun([]Step{{Kind: "action", Config: []byte(`{"type":"nope"}`)}}, nil); r.Status != "failed" {
		t.Fatalf("unknown action should fail: %+v", r)
	}
}
