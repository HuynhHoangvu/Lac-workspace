// Package ownership answers "may the caller change this object?" for modules whose objects have an
// owner: the owner may, workspace owners and admins may, everyone else may not.
package ownership

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

// Querier is satisfied by *pgxpool.Pool and pgx.Tx.
type Querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// RequireAdmin passes workspace owners and admins only.
func RequireAdmin(ctx context.Context) error {
	if t, ok := reqctx.TenantFrom(ctx); ok && (t.Role == "OWNER" || t.Role == "ADMIN") {
		return nil
	}
	return apperr.Forbidden
}

// Require runs query with ($1 = object id, $2 = tenant id). The query selects one text[] column:
// the user ids that own the object. No row means NotFound.
func Require(ctx context.Context, q Querier, query, objectID string) error {
	var owners []string
	err := q.QueryRow(ctx, query, objectID, reqctx.TenantID(ctx)).Scan(&owners)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound
	}
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	me := reqctx.UserID(ctx)
	for _, o := range owners {
		if me != "" && o == me {
			return nil
		}
	}
	return RequireAdmin(ctx)
}
