package events

import (
	"context"
	"testing"
	"time"
)

func TestPublishCompletesCanonicalEnvelope(t *testing.T) {
	bus := NewBus()
	got := make(chan Event, 1)
	bus.Subscribe(func(_ context.Context, event Event) { got <- event })
	bus.Publish(context.Background(), Event{Type: "test.created", TenantID: "tenant-1"})
	select {
	case event := <-got:
		if event.ID == "" || event.IdempotencyKey != event.ID {
			t.Fatalf("event identifiers not populated: %#v", event)
		}
		if event.Version != 1 {
			t.Fatalf("version=%d, want 1", event.Version)
		}
		if event.OccurredAt.IsZero() || !event.OccurredAt.Equal(event.CreatedAt) {
			t.Fatalf("event timestamps not normalized: %#v", event)
		}
	case <-time.After(time.Second):
		t.Fatal("event handler was not called")
	}
}
