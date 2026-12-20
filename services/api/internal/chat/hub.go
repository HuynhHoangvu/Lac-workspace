package chat

import (
	"context"
	"encoding/json"
	"log/slog"
	"sync"

	"github.com/redis/go-redis/v9"
)

// redisChannel carries every chat push across API instances. Each instance
// subscribes once and fans out to its own local connections, so a single node
// works unchanged and adding nodes needs no extra wiring (blueprint §12, §32).
const redisChannel = "chat:push"

// Envelope is what the client receives on the websocket.
type Envelope struct {
	Type           string `json:"type"` // message.created | message.updated | message.deleted | reaction | typing | read
	ConversationID string `json:"conversation_id"`
	TenantID       string `json:"tenant_id"`
	Data           any    `json:"data,omitempty"`
	// ExceptUser is dropped before sending to clients; used only for routing
	// (e.g. don't echo a typing indicator back to its author).
	ExceptUser string `json:"-"`
}

type conn struct {
	userID   string
	tenantID string
	send     chan []byte
	convs    map[string]struct{}
}

type Hub struct {
	rdb *redis.Client
	mu  sync.RWMutex
	// byConv indexes live connections by conversation for O(members) fanout.
	byConv map[string]map[*conn]struct{}
}

func NewHub(rdb *redis.Client) *Hub {
	return &Hub{rdb: rdb, byConv: map[string]map[*conn]struct{}{}}
}

// Run subscribes to Redis and routes incoming envelopes to local connections
// until ctx is cancelled.
func (h *Hub) Run(ctx context.Context) {
	sub := h.rdb.Subscribe(ctx, redisChannel)
	defer func() { _ = sub.Close() }()
	ch := sub.Channel()
	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-ch:
			if !ok {
				return
			}
			var e Envelope
			if err := json.Unmarshal([]byte(msg.Payload), &e); err != nil {
				slog.Error("chat: bad envelope", "err", err)
				continue
			}
			h.routeLocal(e)
		}
	}
}

// Publish broadcasts an envelope to every subscriber instance (including this
// one, via Run).
func (h *Hub) Publish(ctx context.Context, e Envelope) {
	b, err := json.Marshal(e)
	if err != nil {
		return
	}
	if err := h.rdb.Publish(ctx, redisChannel, b).Err(); err != nil {
		slog.Error("chat: publish failed", "err", err)
	}
}

func (h *Hub) routeLocal(e Envelope) {
	// Strip routing-only fields before the client sees the frame.
	out := e
	out.ExceptUser = ""
	b, err := json.Marshal(out)
	if err != nil {
		return
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.byConv[e.ConversationID] {
		if e.ExceptUser != "" && c.userID == e.ExceptUser {
			continue
		}
		select {
		case c.send <- b:
		default: // slow client: drop rather than block the router
		}
	}
}

func (h *Hub) add(c *conn, convIDs []string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, id := range convIDs {
		c.convs[id] = struct{}{}
		if h.byConv[id] == nil {
			h.byConv[id] = map[*conn]struct{}{}
		}
		h.byConv[id][c] = struct{}{}
	}
}

func (h *Hub) remove(c *conn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for id := range c.convs {
		if set := h.byConv[id]; set != nil {
			delete(set, c)
			if len(set) == 0 {
				delete(h.byConv, id)
			}
		}
	}
}

// attachToConversation wires already-connected members into a newly created
// conversation so they receive its events without reconnecting.
func (h *Hub) attachToConversation(convID string, memberIDs []string) {
	want := map[string]struct{}{}
	for _, m := range memberIDs {
		want[m] = struct{}{}
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, set := range h.byConv {
		for c := range set {
			if _, ok := want[c.userID]; !ok {
				continue
			}
			c.convs[convID] = struct{}{}
			if h.byConv[convID] == nil {
				h.byConv[convID] = map[*conn]struct{}{}
			}
			h.byConv[convID][c] = struct{}{}
		}
	}
}
