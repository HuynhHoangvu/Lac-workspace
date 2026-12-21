package chat

import (
	"context"
	"strings"
	"time"
)

// Presence: a user is online while one of their chat sockets is open on any API instance. Each
// instance keeps a short-lived Redis key per connected user and refreshes it, so a crashed
// instance's users drop off within presenceTTL.
const (
	presenceTTL   = 90 * time.Second
	presenceEvery = 30 * time.Second
)

func presenceKey(tenantID, userID string) string { return "presence:" + tenantID + ":" + userID }

func (h *Hub) markOnline(tenantID, userID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = h.rdb.Set(ctx, presenceKey(tenantID, userID), "1", presenceTTL).Err()
}

func (h *Hub) markOffline(tenantID, userID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = h.rdb.Del(ctx, presenceKey(tenantID, userID)).Err()
}

// refreshPresence renews the keys of everyone connected to this instance.
func (h *Hub) refreshPresence() {
	h.mu.RLock()
	type tu struct{ t, u string }
	live := make([]tu, 0, len(h.byUser))
	for uid, set := range h.byUser {
		for c := range set {
			live = append(live, tu{c.tenantID, uid})
			break
		}
	}
	h.mu.RUnlock()
	for _, x := range live {
		h.markOnline(x.t, x.u)
	}
}

func (h *Hub) runPresence(ctx context.Context) {
	t := time.NewTicker(presenceEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			h.refreshPresence()
		}
	}
}

// Online lists the users of a workspace with an open chat connection.
func (h *Hub) Online(ctx context.Context, tenantID string) ([]string, error) {
	prefix := presenceKey(tenantID, "")
	out := []string{}
	iter := h.rdb.Scan(ctx, 0, prefix+"*", 500).Iterator()
	for iter.Next(ctx) {
		out = append(out, strings.TrimPrefix(iter.Val(), prefix))
	}
	return out, iter.Err()
}
