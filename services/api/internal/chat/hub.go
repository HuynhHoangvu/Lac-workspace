package chat

import (
	"context"
	"encoding/json"
	"log/slog"
	"slices"
	"sync"

	"github.com/redis/go-redis/v9"

	"github.com/lark-platform/api/shared/reqctx"
)

// redisChannel carries every chat push across API instances. Each instance
// subscribes once and fans out to its own local connections, so a single node
// works unchanged and adding nodes needs no extra wiring (blueprint §12, §32).
const redisChannel = "chat:push"

// Envelope is what the client receives on the websocket.
type Envelope struct {
	Type           string `json:"type"` // message.created | message.updated | message.deleted | reaction | typing | read | members.changed
	ConversationID string `json:"conversation_id"`
	TenantID       string `json:"tenant_id"`
	Data           any    `json:"data,omitempty"`
	// ExceptUser is dropped before sending to clients; used only for routing
	// (e.g. don't echo a typing indicator back to its author).
	ExceptUser string `json:"-"`
	// ToUsers sends to these people's connections instead of a conversation.
	ToUsers []string `json:"to_users,omitempty"`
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
	byUser map[string]map[*conn]struct{}
}

func NewHub(rdb *redis.Client) *Hub {
	return &Hub{rdb: rdb, byConv: map[string]map[*conn]struct{}{}, byUser: map[string]map[*conn]struct{}{}}
}

// Run subscribes to Redis and routes incoming envelopes to local connections
// until ctx is cancelled.
func (h *Hub) Run(ctx context.Context) {
	go h.runPresence(ctx)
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
			if e.Type == membersChangedType {
				// Data arrives as a generic map: read it again with its real type.
				var full struct {
					Data memberChange `json:"data"`
				}
				_ = json.Unmarshal([]byte(msg.Payload), &full)
				h.attach(e.ConversationID, full.Data.Added)
				h.routeLocal(e) // before detaching, so a removed person's app hears about it
				h.detach(e.ConversationID, full.Data.Removed)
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
	out.ExceptUser, out.ToUsers = "", nil
	b, err := json.Marshal(out)
	if err != nil {
		return
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	if len(e.ToUsers) > 0 {
		for _, uid := range e.ToUsers {
			for c := range h.byUser[uid] {
				if c.tenantID != e.TenantID {
					continue
				}
				select {
				case c.send <- b:
				default:
				}
			}
		}
		return
	}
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
	go h.markOnline(c.tenantID, c.userID)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.byUser[c.userID] == nil {
		h.byUser[c.userID] = map[*conn]struct{}{}
	}
	h.byUser[c.userID][c] = struct{}{}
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
	if set := h.byUser[c.userID]; set != nil {
		delete(set, c)
		if len(set) == 0 {
			delete(h.byUser, c.userID)
			go h.markOffline(c.tenantID, c.userID)
		}
	}
	for id := range c.convs {
		if set := h.byConv[id]; set != nil {
			delete(set, c)
			if len(set) == 0 {
				delete(h.byConv, id)
			}
		}
	}
}

// membersChanged tells every API instance to route (or stop routing) a conversation to people who
// are already connected, and tells the members' apps to reload their list.
func (s *Service) membersChanged(ctx context.Context, convID string, added, removed []string) {
	s.hub.Publish(ctx, Envelope{
		Type: membersChangedType, ConversationID: convID, TenantID: reqctx.TenantID(ctx),
		Data: memberChange{Added: added, Removed: removed},
	})
}

const membersChangedType = "members.changed"

type memberChange struct {
	Added   []string `json:"added"`
	Removed []string `json:"removed"`
}

func (h *Hub) attach(convID string, userIDs []string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, uid := range userIDs {
		for c := range h.byUser[uid] {
			c.convs[convID] = struct{}{}
			if h.byConv[convID] == nil {
				h.byConv[convID] = map[*conn]struct{}{}
			}
			h.byConv[convID][c] = struct{}{}
		}
	}
}

func (h *Hub) detach(convID string, userIDs []string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, uid := range userIDs {
		for c := range h.byUser[uid] {
			delete(c.convs, convID)
			delete(h.byConv[convID], c)
		}
	}
	if len(h.byConv[convID]) == 0 {
		delete(h.byConv, convID)
	}
}

// NotifyUsers tells these people's open apps that the bell has something new.
func (h *Hub) NotifyUsers(ctx context.Context, tenantID string, userIDs []string) {
	h.Publish(ctx, Envelope{Type: "notification.new", TenantID: tenantID, ToUsers: userIDs})
}

// Signal hands data to one person's open tabs, for a video call between browsers.
func (h *Hub) Signal(ctx context.Context, tenantID, userID string, data any) {
	h.Publish(ctx, Envelope{Type: "meeting.signal", TenantID: tenantID, ToUsers: []string{userID}, Data: data})
}

// Changed tells these people's open screens that something under topic (approval, attendance,
// calendar) changed; the app reloads that part through the API, which still checks access.
func (h *Hub) Changed(ctx context.Context, tenantID string, userIDs []string, topic string) {
	ids := slices.Clone(userIDs)
	slices.Sort(ids)
	h.Publish(ctx, Envelope{Type: "changed", TenantID: tenantID, ToUsers: slices.Compact(ids), Data: map[string]string{"topic": topic}})
}
