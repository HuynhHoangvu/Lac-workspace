package copilot

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"
)

// Block is one piece of a message: text, a tool request from the model, or a tool result we send back.
type Block struct {
	Type      string          `json:"type"` // text | tool_use | tool_result | thinking
	Text      string          `json:"text,omitempty"`
	ID        string          `json:"id,omitempty"`
	Name      string          `json:"name,omitempty"`
	Input     json.RawMessage `json:"input,omitempty"`
	ToolUseID string          `json:"tool_use_id,omitempty"`
	Content   string          `json:"content,omitempty"`
	// Thinking blocks must go back to the API unchanged, even when the text is empty.
	Thinking  *string `json:"thinking,omitempty"`
	Signature string  `json:"signature,omitempty"`
	Data      string  `json:"data,omitempty"` // redacted_thinking
}

type Message struct {
	Role    string  `json:"role"` // user | assistant
	Content []Block `json:"content"`
}

type Tool struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"input_schema"`
}

type Reply struct {
	Blocks []Block
	Stop   string // end_turn | tool_use | max_tokens ...
}

// LLM is the only thing that leaves the building. Tests swap in a fake; production uses Anthropic.
type LLM interface {
	Complete(ctx context.Context, system string, tools []Tool, msgs []Message) (Reply, error)
}

type anthropic struct {
	key, model, base string
	hc               *http.Client
}

// NewAnthropic talks to the Anthropic Messages API. baseURL may be empty (the public endpoint).
func NewAnthropic(apiKey, model, baseURL string) LLM {
	if baseURL == "" {
		baseURL = "https://api.anthropic.com"
	}
	return &anthropic{key: apiKey, model: model, base: baseURL, hc: &http.Client{Timeout: 60 * time.Second}}
}

func (a *anthropic) Complete(ctx context.Context, system string, tools []Tool, msgs []Message) (Reply, error) {
	body, _ := json.Marshal(map[string]any{
		"model": a.model, "max_tokens": 8000, "output_config": map[string]string{"effort": "low"}, "system": system, "tools": tools, "messages": msgs,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.base+"/v1/messages", bytes.NewReader(body))
	if err != nil {
		return Reply{}, err
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("x-api-key", a.key)
	req.Header.Set("anthropic-version", "2023-06-01")
	resp, err := a.hc.Do(req)
	if err != nil {
		return Reply{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if resp.StatusCode != http.StatusOK {
		// The body may echo prompt text, so log only a short prefix and never return it to the client.
		snippet := raw
		if len(snippet) > 300 {
			snippet = snippet[:300]
		}
		slog.Error("copilot: llm error", "status", resp.StatusCode, "body", string(snippet))
		return Reply{}, fmt.Errorf("llm status %d", resp.StatusCode)
	}
	var out struct {
		Content    []Block `json:"content"`
		StopReason string  `json:"stop_reason"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return Reply{}, err
	}
	return Reply{Blocks: out.Content, Stop: out.StopReason}, nil
}
