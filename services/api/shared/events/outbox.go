package events

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	sweepEvery  = 15 * time.Second
	maxAttempts = 10
)

// SetOutbox makes the bus durable. Call during wiring, before Publish is used.
// Without it the bus stays in-memory best-effort (unit tests).
func (b *Bus) SetOutbox(pool *pgxpool.Pool) { b.pool = pool }

// Enqueue stores the event inside the caller's transaction, so it exists if and only if the data
// change commits. After tx.Commit the caller must call Dispatch with the returned event.
func (b *Bus) Enqueue(ctx context.Context, tx pgx.Tx, e Event) (Event, error) {
	e = normalize(e)
	raw, err := json.Marshal(e)
	if err != nil {
		return e, err
	}
	_, err = tx.Exec(ctx, `INSERT INTO outbox_events (id, event) VALUES ($1, $2)`, e.ID, raw)
	return e, err
}

// Dispatch runs the handlers of an event already stored by Enqueue, then removes the outbox row.
func (b *Bus) Dispatch(e Event) { go b.run(e, true) }

// RunOutbox re-dispatches events whose handlers never finished (process crashed or was redeployed).
func (b *Bus) RunOutbox(ctx context.Context) {
	if b.pool == nil {
		return
	}
	t := time.NewTicker(sweepEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if _, err := b.pool.Exec(ctx,
				`UPDATE outbox_events SET status = 'failed' WHERE status = 'pending' AND attempts >= $1 AND next_attempt_at <= now()`,
				maxAttempts); err != nil {
				slog.ErrorContext(ctx, "outbox: mark failed", "err", err)
			}
			evs, err := b.claimStale(ctx, 50)
			if err != nil {
				slog.ErrorContext(ctx, "outbox: claim failed", "err", err)
				continue
			}
			for _, e := range evs {
				go b.run(e, true)
			}
		}
	}
}

// claimStale leases due rows (next_attempt_at pushed 1 minute ahead) so no two sweepers take one.
func (b *Bus) claimStale(ctx context.Context, limit int) ([]Event, error) {
	rows, err := b.pool.Query(ctx,
		`UPDATE outbox_events SET attempts = attempts + 1, next_attempt_at = now() + interval '1 minute'
		 WHERE id IN (SELECT id FROM outbox_events WHERE status = 'pending' AND attempts < $2 AND next_attempt_at <= now()
		              ORDER BY next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED)
		 RETURNING event`, limit, maxAttempts)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Event
	for rows.Next() {
		var raw []byte
		var e Event
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &e); err != nil {
			slog.Error("outbox: bad event json", "err", err)
			continue
		}
		out = append(out, normalize(e))
	}
	return out, rows.Err()
}

func (b *Bus) store(ctx context.Context, e Event) bool {
	raw, err := json.Marshal(e)
	if err == nil {
		_, err = b.pool.Exec(ctx, `INSERT INTO outbox_events (id, event) VALUES ($1, $2) ON CONFLICT DO NOTHING`, e.ID, raw)
	}
	if err != nil {
		slog.ErrorContext(ctx, "outbox: store failed, event is best-effort", "type", e.Type, "err", err)
	}
	return err == nil
}
