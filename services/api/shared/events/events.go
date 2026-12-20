// Package events is a tiny in-process publish/subscribe bus. Feature modules
// emit domain events (message.created, ...) without knowing who consumes them;
// notifications, webhooks (Phase 5) and automation (Phase 6) subscribe.
//
// Delivery is asynchronous and best-effort: each subscriber runs in its own
// goroutine and a slow or panicking subscriber cannot block the publisher.
package events

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lark-platform/api/shared/id"
)

type Actor struct {
	ID   string `json:"id"`
	Kind string `json:"kind,omitempty"`
}

type Resource struct {
	Type string `json:"type"`
	ID   string `json:"id"`
}

type Event struct {
	ID             string    `json:"id"`
	TenantID       string    `json:"tenant_id"`
	Actor          Actor     `json:"actor"`
	Type           string    `json:"type"`
	Resource       Resource  `json:"resource"`
	Version        int       `json:"version"`
	OccurredAt     time.Time `json:"occurred_at"`
	IdempotencyKey string    `json:"idempotency_key"`
	Payload        any       `json:"data,omitempty"`
	// CreatedAt remains populated for older consumers. New code should use OccurredAt.
	CreatedAt time.Time `json:"-"`
}

type Handler func(context.Context, Event)

type Bus struct {
	mu       sync.RWMutex
	handlers []Handler
	pool     *pgxpool.Pool // optional outbox, see SetOutbox
}

func NewBus() *Bus { return &Bus{} }

// Subscribe registers a handler for every event. Call during wiring only.
func (b *Bus) Subscribe(h Handler) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.handlers = append(b.handlers, h)
}

// normalize fills the defaults of an event.
func normalize(e Event) Event {
	if e.ID == "" {
		e.ID = id.Prefixed("evt")
	}
	if e.Version == 0 {
		e.Version = 1
	}
	if e.OccurredAt.IsZero() {
		e.OccurredAt = e.CreatedAt
	}
	if e.OccurredAt.IsZero() {
		e.OccurredAt = time.Now().UTC()
	}
	if e.CreatedAt.IsZero() {
		e.CreatedAt = e.OccurredAt
	}
	if e.IdempotencyKey == "" {
		e.IdempotencyKey = e.ID
	}
	return e
}

// Publish fans the event out to all handlers, each on its own goroutine. It does not wait for
// them. With an outbox set, the event is stored first and removed after every handler returned
// without panicking, so a crash in between leaves it for the sweeper (at-least-once). Prefer
// Enqueue + Dispatch when the event belongs to a data change, so both commit together.
func (b *Bus) Publish(ctx context.Context, e Event) {
	e = normalize(e)
	stored := b.pool != nil && b.store(ctx, e)
	go b.run(e, stored)
}

// run executes all handlers and, when the event is stored, deletes its outbox row on success.
func (b *Bus) run(e Event, stored bool) {
	b.mu.RLock()
	hs := make([]Handler, len(b.handlers))
	copy(hs, b.handlers)
	b.mu.RUnlock()

	var wg sync.WaitGroup
	var mu sync.Mutex
	ok := true
	for _, h := range hs {
		h := h
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() {
				if r := recover(); r != nil {
					slog.Error("event handler panicked", "type", e.Type, "panic", r)
					mu.Lock()
					ok = false
					mu.Unlock()
				}
			}()
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			h(ctx, e)
		}()
	}
	wg.Wait()
	if stored && ok {
		if _, err := b.pool.Exec(context.Background(), `DELETE FROM outbox_events WHERE id = $1`, e.ID); err != nil {
			slog.Error("outbox: delete failed", "id", e.ID, "err", err)
		}
	}
}
