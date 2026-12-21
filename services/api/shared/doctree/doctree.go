// Package doctree answers "how far may the caller go with this folder, document or Drive file?".
// The rule itself lives in SQL (doc_level, migration 00045) so that listings and search filter with
// exactly the same check as a single open or change.
package doctree

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

// Levels, lowest to highest. Each one includes the ones below it.
const (
	None    = 0
	View    = 1
	Comment = 2
	Edit    = 3
	Manage  = 4
)

// Names are the level names used in the API.
var Names = []string{"", "view", "comment", "edit", "manage"}

// Parse turns an API level name into a level; ok is false for an unknown name.
func Parse(name string) (int, bool) {
	for i, n := range Names {
		if n == name && i > 0 {
			return i, true
		}
	}
	return 0, false
}

// Querier is satisfied by *pgxpool.Pool and pgx.Tx.
type Querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Level returns the caller's level on one item. kind is "folder", "document" or "file".
func Level(ctx context.Context, q Querier, kind, id string) (int, error) {
	t, _ := reqctx.TenantFrom(ctx)
	var n int
	if err := q.QueryRow(ctx, `SELECT doc_level($1, $2, $3, $4)`, kind, id, reqctx.UserID(ctx), t.Role).Scan(&n); err != nil {
		return 0, apperr.Internal.WithCause(err)
	}
	return n, nil
}

// Require passes when the caller has at least min on the item. Someone who cannot even see it gets
// NotFound, so ids cannot be probed; someone who sees it but may not do this gets Forbidden.
func Require(ctx context.Context, q Querier, kind, id string, min int) (int, error) {
	n, err := Level(ctx, q, kind, id)
	if err != nil {
		return 0, err
	}
	if n == None {
		return 0, apperr.NotFound
	}
	if n < min {
		return n, apperr.Forbidden
	}
	return n, nil
}
