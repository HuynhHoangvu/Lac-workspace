package platform

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

type store struct{ db *pgxpool.Pool }

type APIKey struct {
	ID         string
	TenantID   string
	UserID     string
	Name       string
	Prefix     string
	Scopes     []string
	LastUsedAt *time.Time
	RevokedAt  *time.Time
	CreatedAt  time.Time
}

type Bot struct {
	ID        string
	TenantID  string
	UserID    string
	Name      string
	AvatarURL *string
	Scopes    []string
	RevokedAt *time.Time
	CreatedAt time.Time
}

type Webhook struct {
	ID         string
	TenantID   string
	URL        string
	Secret     string
	EventTypes []string
	Status     string
	CreatedAt  time.Time
}

type Delivery struct {
	ID             string
	WebhookID      string
	TenantID       string
	EventID        string
	EventType      string
	Payload        []byte
	Status         string
	Attempt        int
	ResponseStatus *int
	ResponseBody   *string
	NextAttemptAt  time.Time
	DeliveredAt    *time.Time
	CreatedAt      time.Time

	// populated only by claimDueDeliveries, for the dispatcher
	dURL    string
	dSecret string
}

// Principal is what a bearer token resolves to.
type Principal struct {
	Kind     string // "apikey" | "bot"
	ID       string
	UserID   string
	TenantID string
	Scopes   []string
}

// ── api keys ──────────────────────────────────────────────────────────────

func (s *store) createAPIKey(ctx context.Context, k APIKey, keyHash, createdBy string) (APIKey, error) {
	k.ID = id.New()
	err := s.db.QueryRow(ctx,
		`INSERT INTO api_keys (id, tenant_id, user_id, name, prefix, key_hash, scopes, created_by)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING created_at`,
		k.ID, k.TenantID, k.UserID, k.Name, k.Prefix, keyHash, k.Scopes, createdBy).Scan(&k.CreatedAt)
	return k, err
}

func (s *store) listAPIKeys(ctx context.Context, tenantID string) ([]APIKey, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, tenant_id, user_id, name, prefix, scopes, last_used_at, revoked_at, created_at
		 FROM api_keys WHERE tenant_id = $1 ORDER BY created_at DESC`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []APIKey
	for rows.Next() {
		var k APIKey
		if err := rows.Scan(&k.ID, &k.TenantID, &k.UserID, &k.Name, &k.Prefix, &k.Scopes,
			&k.LastUsedAt, &k.RevokedAt, &k.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, k)
	}
	return out, rows.Err()
}

func (s *store) revokeAPIKey(ctx context.Context, tenantID, keyID string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND tenant_id = $2 AND revoked_at IS NULL`,
		keyID, tenantID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

// ── bots ──────────────────────────────────────────────────────────────────

func (s *store) createBot(ctx context.Context, b Bot, tokenHash, createdBy string) (Bot, error) {
	b.ID = id.New()
	err := s.db.QueryRow(ctx,
		`INSERT INTO bots (id, tenant_id, user_id, name, avatar_url, token_hash, scopes, created_by)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING created_at`,
		b.ID, b.TenantID, b.UserID, b.Name, b.AvatarURL, tokenHash, b.Scopes, createdBy).Scan(&b.CreatedAt)
	return b, err
}

func (s *store) listBots(ctx context.Context, tenantID string) ([]Bot, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, tenant_id, user_id, name, avatar_url, scopes, revoked_at, created_at
		 FROM bots WHERE tenant_id = $1 ORDER BY created_at DESC`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Bot
	for rows.Next() {
		var b Bot
		if err := rows.Scan(&b.ID, &b.TenantID, &b.UserID, &b.Name, &b.AvatarURL, &b.Scopes,
			&b.RevokedAt, &b.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

func (s *store) revokeBot(ctx context.Context, tenantID, botID string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE bots SET revoked_at = now() WHERE id = $1 AND tenant_id = $2 AND revoked_at IS NULL`,
		botID, tenantID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

// ── bearer principal resolution ───────────────────────────────────────────

func (s *store) principalByTokenHash(ctx context.Context, tokenHash string) (Principal, error) {
	var p Principal
	err := s.db.QueryRow(ctx,
		`SELECT 'apikey', id, user_id, tenant_id, scopes FROM api_keys
		 WHERE key_hash = $1 AND revoked_at IS NULL`, tokenHash).
		Scan(&p.Kind, &p.ID, &p.UserID, &p.TenantID, &p.Scopes)
	if err == nil {
		return p, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Principal{}, err
	}
	err = s.db.QueryRow(ctx,
		`SELECT 'bot', id, user_id, tenant_id, scopes FROM bots
		 WHERE token_hash = $1 AND revoked_at IS NULL`, tokenHash).
		Scan(&p.Kind, &p.ID, &p.UserID, &p.TenantID, &p.Scopes)
	if errors.Is(err, pgx.ErrNoRows) {
		return Principal{}, apperr.Unauthorized
	}
	return p, err
}

func (s *store) touchAPIKey(ctx context.Context, keyID string) {
	_, _ = s.db.Exec(ctx, `UPDATE api_keys SET last_used_at = now() WHERE id = $1`, keyID)
}

// ── webhooks ──────────────────────────────────────────────────────────────

func (s *store) createWebhook(ctx context.Context, w Webhook, createdBy string) (Webhook, error) {
	w.ID = id.New()
	err := s.db.QueryRow(ctx,
		`INSERT INTO webhooks (id, tenant_id, url, secret, event_types, created_by)
		 VALUES ($1,$2,$3,$4,$5,$6) RETURNING status, created_at`,
		w.ID, w.TenantID, w.URL, w.Secret, w.EventTypes, createdBy).Scan(&w.Status, &w.CreatedAt)
	return w, err
}

func (s *store) listWebhooks(ctx context.Context, tenantID string) ([]Webhook, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, tenant_id, url, secret, event_types, status, created_at
		 FROM webhooks WHERE tenant_id = $1 ORDER BY created_at DESC`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Webhook
	for rows.Next() {
		var w Webhook
		if err := rows.Scan(&w.ID, &w.TenantID, &w.URL, &w.Secret, &w.EventTypes, &w.Status, &w.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

func (s *store) webhooksForEvent(ctx context.Context, tenantID, eventType string) ([]Webhook, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, tenant_id, url, secret, event_types, status, created_at
		 FROM webhooks
		 WHERE tenant_id = $1 AND status = 'active'
		   AND (cardinality(event_types) = 0 OR $2 = ANY(event_types))`, tenantID, eventType)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Webhook
	for rows.Next() {
		var w Webhook
		if err := rows.Scan(&w.ID, &w.TenantID, &w.URL, &w.Secret, &w.EventTypes, &w.Status, &w.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

func (s *store) updateWebhook(ctx context.Context, tenantID, id, url, status string, eventTypes []string) (Webhook, error) {
	var w Webhook
	err := s.db.QueryRow(ctx,
		`UPDATE webhooks SET url = $3, status = $4, event_types = $5
		 WHERE id = $1 AND tenant_id = $2
		 RETURNING id, tenant_id, url, secret, event_types, status, created_at`,
		id, tenantID, url, status, eventTypes).
		Scan(&w.ID, &w.TenantID, &w.URL, &w.Secret, &w.EventTypes, &w.Status, &w.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Webhook{}, apperr.NotFound
	}
	return w, err
}

func (s *store) deleteWebhook(ctx context.Context, tenantID, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM webhooks WHERE id = $1 AND tenant_id = $2`, id, tenantID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

// ── deliveries ────────────────────────────────────────────────────────────

func (s *store) insertDelivery(ctx context.Context, d Delivery) (string, error) {
	d.ID = id.Prefixed("whd")
	ct, err := s.db.Exec(ctx,
		`INSERT INTO webhook_deliveries (id, webhook_id, tenant_id, event_id, event_type, payload, next_attempt_at)
		 VALUES ($1,$2,$3,$4,$5,$6, now() + interval '1 minute')
		 ON CONFLICT (webhook_id, event_id) DO NOTHING`,
		d.ID, d.WebhookID, d.TenantID, d.EventID, d.EventType, d.Payload)
	if err != nil {
		return "", err
	}
	if ct.RowsAffected() == 0 {
		return "", nil // re-dispatched event: delivery already exists
	}
	return d.ID, nil
}

func (s *store) markDelivery(ctx context.Context, deliveryID, status string, attempt int, respStatus int, respBody string, nextAttempt *time.Time) error {
	_, err := s.db.Exec(ctx,
		`UPDATE webhook_deliveries
		 SET status = $2, attempt = $3, response_status = $4, response_body = $5,
		     next_attempt_at = COALESCE($6, next_attempt_at),
		     delivered_at = CASE WHEN $2 = 'delivered' THEN now() ELSE delivered_at END
		 WHERE id = $1`,
		deliveryID, status, attempt, respStatus, respBody, nextAttempt)
	return err
}

// claimDueDeliveries leases due rows atomically (next_attempt_at pushed 1 minute ahead) so two
// ticks or two API instances never pick the same delivery. markDelivery overwrites the lease.
func (s *store) claimDueDeliveries(ctx context.Context, limit int) ([]Delivery, error) {
	rows, err := s.db.Query(ctx,
		`WITH c AS (
		   UPDATE webhook_deliveries SET next_attempt_at = now() + interval '1 minute'
		   WHERE id IN (SELECT id FROM webhook_deliveries
		                WHERE status = 'pending' AND next_attempt_at <= now()
		                ORDER BY next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED)
		   RETURNING id, webhook_id, tenant_id, event_id, event_type, payload, status, attempt)
		 SELECT c.id, c.webhook_id, c.tenant_id, c.event_id, c.event_type, c.payload,
		        c.status, c.attempt, w.url, w.secret
		 FROM c JOIN webhooks w ON w.id = c.webhook_id`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Delivery
	for rows.Next() {
		var d Delivery
		if err := rows.Scan(&d.ID, &d.WebhookID, &d.TenantID, &d.EventID, &d.EventType, &d.Payload,
			&d.Status, &d.Attempt, &d.dURL, &d.dSecret); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *store) listDeliveries(ctx context.Context, tenantID, webhookID string, limit int) ([]Delivery, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, webhook_id, tenant_id, event_id, event_type, payload, status, attempt,
		        response_status, response_body, next_attempt_at, delivered_at, created_at
		 FROM webhook_deliveries
		 WHERE tenant_id = $1 AND webhook_id = $2
		 ORDER BY created_at DESC LIMIT $3`, tenantID, webhookID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Delivery
	for rows.Next() {
		var d Delivery
		if err := rows.Scan(&d.ID, &d.WebhookID, &d.TenantID, &d.EventID, &d.EventType, &d.Payload,
			&d.Status, &d.Attempt, &d.ResponseStatus, &d.ResponseBody, &d.NextAttemptAt,
			&d.DeliveredAt, &d.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *store) requeueDelivery(ctx context.Context, tenantID, deliveryID string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE webhook_deliveries SET status = 'pending', next_attempt_at = now()
		 WHERE id = $1 AND tenant_id = $2`, deliveryID, tenantID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}
