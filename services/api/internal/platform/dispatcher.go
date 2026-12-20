package platform

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/safehttp"
)

const (
	maxDeliveryAttempts = 6
	deliveryTimeout     = 10 * time.Second
	dispatcherTick      = 20 * time.Second
)

// Dispatcher turns domain events into signed webhook deliveries and retries
// failed ones with exponential backoff (blueprint §26). It is deliberately a
// small in-process worker — swap for asynq when durability across restarts
// matters (ADR 0007).
type Dispatcher struct {
	store *store
	http  *http.Client
}

func newDispatcher(st *store) *Dispatcher {
	return &Dispatcher{store: st, http: safehttp.Client(deliveryTimeout)}
}

// wireEvent is the events.Bus subscriber.
func (d *Dispatcher) wireEvent(ctx context.Context, e events.Event) {
	if e.TenantID == "" {
		return
	}
	hooks, err := d.store.webhooksForEvent(ctx, e.TenantID, e.Type)
	if err != nil || len(hooks) == 0 {
		return
	}
	envelope := map[string]any{
		"id":              e.ID,
		"type":            e.Type,
		"tenant_id":       e.TenantID,
		"actor":           e.Actor,
		"resource":        e.Resource,
		"version":         e.Version,
		"occurred_at":     e.OccurredAt.UTC().Format(time.RFC3339),
		"idempotency_key": e.IdempotencyKey,
		"data":            e.Payload,
	}
	body, _ := json.Marshal(envelope)

	for _, w := range hooks {
		did, err := d.store.insertDelivery(ctx, Delivery{
			WebhookID: w.ID, TenantID: e.TenantID, EventID: e.ID, EventType: e.Type, Payload: body,
		})
		if err != nil {
			slog.ErrorContext(ctx, "webhook: insert delivery failed", "err", err)
			continue
		}
		if did == "" {
			continue
		}
		go d.attempt(context.Background(), did, w.URL, w.Secret, e.Type, body, 0)
	}
}

// Run re-attempts due deliveries until ctx is cancelled.
func (d *Dispatcher) Run(ctx context.Context) {
	t := time.NewTicker(dispatcherTick)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			due, err := d.store.claimDueDeliveries(ctx, 50)
			if err != nil {
				slog.ErrorContext(ctx, "webhook: claim due failed", "err", err)
				continue
			}
			for _, dv := range due {
				d.attempt(ctx, dv.ID, dv.dURL, dv.dSecret, dv.EventType, dv.Payload, dv.Attempt)
			}
		}
	}
}

func sign(secret string, body []byte) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write(body)
	return "sha256=" + hex.EncodeToString(m.Sum(nil))
}

func (d *Dispatcher) attempt(ctx context.Context, deliveryID, url, secret, eventType string, body []byte, prevAttempt int) {
	attempt := prevAttempt + 1

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		d.fail(ctx, deliveryID, attempt, 0, "bad url: "+err.Error())
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "Lark-Webhooks/1")
	req.Header.Set("X-Lark-Event", eventType)
	req.Header.Set("X-Lark-Delivery", deliveryID)
	req.Header.Set("X-Lark-Signature", sign(secret, body))

	resp, err := d.http.Do(req)
	if err != nil {
		d.fail(ctx, deliveryID, attempt, 0, err.Error())
		return
	}
	defer func() { _ = resp.Body.Close() }()
	snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))

	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		_ = d.store.markDelivery(ctx, deliveryID, "delivered", attempt, resp.StatusCode, string(snippet), nil)
		return
	}
	d.fail(ctx, deliveryID, attempt, resp.StatusCode, string(snippet))
}

func (d *Dispatcher) fail(ctx context.Context, deliveryID string, attempt, status int, msg string) {
	if attempt >= maxDeliveryAttempts {
		_ = d.store.markDelivery(ctx, deliveryID, "failed", attempt, status, msg, nil)
		return
	}
	// exponential backoff: 30s, 60s, 2m, 4m, 8m …
	backoff := time.Duration(30<<(attempt-1)) * time.Second
	next := time.Now().Add(backoff)
	_ = d.store.markDelivery(ctx, deliveryID, "pending", attempt, status, msg, &next)
}
