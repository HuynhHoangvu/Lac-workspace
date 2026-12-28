// Package pglock runs a function in a transaction that first takes a Postgres advisory lock on a
// key. Use it for "check, then write" rules that the schema cannot express as a constraint
// (alternating clock-in/out, one response per user): every caller with the same key is serialised,
// and each statement inside sees the previous caller's committed rows (READ COMMITTED takes a
// fresh snapshot per statement, after the lock is held).
package pglock

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// DB is met by both *pgxpool.Pool and pgx.Tx, so a store runs the same queries in or out of a transaction.
type DB interface {
	Begin(ctx context.Context) (pgx.Tx, error)
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func Tx(ctx context.Context, pool DB, key string, fn func(tx pgx.Tx) error) error {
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

// SeedOnce fills table with a workspace's starter rows when it has none. A page that fires several
// requests at once would otherwise seed several copies.
func SeedOnce(ctx context.Context, db DB, table, tenantID string, seed func(tx DB) error) error {
	filled := func(q DB) (has bool, err error) {
		err = q.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM `+table+` WHERE tenant_id = $1)`, tenantID).Scan(&has)
		return has, err
	}
	if has, err := filled(db); err != nil || has {
		return err
	}
	return Tx(ctx, db, "seed:"+table+":"+tenantID, func(tx pgx.Tx) error {
		if has, err := filled(tx); err != nil || has {
			return err
		}
		return seed(tx)
	})
}
