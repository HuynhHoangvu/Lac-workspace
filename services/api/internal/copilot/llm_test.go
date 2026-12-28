package copilot

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestThinkingBlocksGoBackUnchanged(t *testing.T) {
	const content = `[{"type":"thinking","thinking":"","signature":"sig"},{"type":"tool_use","id":"t1","name":"search_docs","input":{"query":"x"}}]`
	var sent string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		sent = string(b)
		_, _ = io.WriteString(w, `{"stop_reason":"tool_use","content":`+content+`}`)
	}))
	defer srv.Close()
	llm := NewAnthropic("k", "m", srv.URL)
	reply, err := llm.Complete(context.Background(), "s", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := llm.Complete(context.Background(), "s", nil, []Message{{Role: "assistant", Content: reply.Blocks}}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(sent, `"thinking":""`) || !strings.Contains(sent, `"signature":"sig"`) {
		t.Fatalf("thinking block changed on the way back: %s", sent)
	}
	if !json.Valid([]byte(sent)) {
		t.Fatal("invalid body")
	}
}
