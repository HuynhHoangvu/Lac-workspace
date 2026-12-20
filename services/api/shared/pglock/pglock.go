// Package pglock runs a function in a transaction that first takes a Postgres advisory lock on a
// key. Use it for "check, then write" rules that the schema cannot express as a constraint
// (alternating clock-in/out, one response per user): every caller with the same key is serialised,
// and each statement inside sees the previous caller's committed rows (READ COMMITTED takes a
// fresh snapshot per statement, after the lock is held).
package pglock

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func Tx(ctx context.Context, pool *pgxpool.Pool, key string, fn func(tx pgx.Tx) error) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }() // no-op after Commit
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, key); err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
