// Package audit appends immutable records of sensitive actions (blueprint §38).
// Failures to write an audit row are logged but never block the caller.
package audit

import (
	"context"
	"encoding/json"
	"log/slog"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/reqctx"
)

type Recorder struct{ db *pgxpool.Pool }

func New(db *pgxpool.Pool) *Recorder { return &Recorder{db: db} }

// Record writes one audit entry. actorID and tenantID are taken from ctx when
// present, as is the client IP. resourceType/resourceID and meta are optional.
func (rec *Recorder) Record(ctx context.Context, action, resourceType, resourceID string, meta map[string]any) {
	if meta == nil {
		meta = map[string]any{}
	}
	raw, _ := json.Marshal(meta)

	var tenantID, actorID *string
	if t, ok := reqctx.TenantFrom(ctx); ok && t.ID != "" {
		tenantID = &t.ID
	}
	if uid := reqctx.UserID(ctx); uid != "" {
		actorID = &uid
	}

	const q = `INSERT INTO audit_logs (id, tenant_id, actor_id, action, resource_type, resource_id, metadata, ip)
	           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`
	_, err := rec.db.Exec(ctx, q, id.New(), tenantID, actorID, action,
		nullable(resourceType), nullable(resourceID), raw, nullable(reqctx.IP(ctx)))
	if err != nil {
		slog.ErrorContext(ctx, "audit write failed", "action", action, "err", err)
	}
}

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
