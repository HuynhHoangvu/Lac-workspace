// Package tenantref verifies that an id supplied by the client (a parent object, a user, a file)
// belongs to the caller's tenant before it is used in a write. Row-level security only checks the
// tenant_id of the row being written, so it cannot stop a tenant-A user from attaching a new row
// to a tenant-B parent: that has to be checked in code, and this is the one place that does it.
package tenantref

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
)

// Table is a closed set (never built from user input), so the name can go into SQL safely.
type Table string

const (
	MeegleProjects Table = "meegle_projects"
	MeegleSprints  Table = "meegle_sprints"
	MeegleTasks    Table = "meegle_tasks"
	SlideDecks     Table = "slide_decks"
	Slides         Table = "slides"
	Webinars       Table = "webinars"
	OKRCycles      Table = "okr_cycles"
	OKRObjectives  Table = "okr_objectives"
	Files          Table = "files"
	Meetings       Table = "meetings"
	WikiSpaces     Table = "wiki_spaces"
	Departments    Table = "departments"
)

var known = map[Table]bool{
	MeegleProjects: true, MeegleSprints: true, MeegleTasks: true, SlideDecks: true, Slides: true,
	Webinars: true, OKRCycles: true, OKRObjectives: true, Files: true, Meetings: true, WikiSpaces: true, Departments: true,
}

// Querier is satisfied by *pgxpool.Pool and pgx.Tx.
type Querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Check returns apperr.NotFound unless table has a row with this id in tenantID. NotFound (not
// Forbidden) so ids of other tenants cannot be probed.
func Check(ctx context.Context, q Querier, table Table, tenantID, id string) error {
	if !known[table] {
		panic("tenantref: unknown table " + string(table))
	}
	var one int
	err := q.QueryRow(ctx, `SELECT 1 FROM `+string(table)+` WHERE id = $1 AND tenant_id = $2`, id, tenantID).Scan(&one)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound
	}
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	return nil
}

// CheckOpt is Check for optional references: nil or empty passes.
func CheckOpt(ctx context.Context, q Querier, table Table, tenantID string, id *string) error {
	if id == nil || *id == "" {
		return nil
	}
	return Check(ctx, q, table, tenantID, *id)
}

// CheckAll verifies every id (e.g. attached file ids).
func CheckAll(ctx context.Context, q Querier, table Table, tenantID string, ids []string) error {
	for _, id := range ids {
		if err := Check(ctx, q, table, tenantID, id); err != nil {
			return err
		}
	}
	return nil
}

// CheckMember verifies userID has an active membership in tenantID (for owner/assignee fields).
func CheckMember(ctx context.Context, q Querier, tenantID, userID string) error {
	if userID == "" {
		return nil
	}
	var one int
	err := q.QueryRow(ctx, `SELECT 1 FROM memberships WHERE tenant_id = $1 AND user_id = $2 AND status = 'active'`, tenantID, userID).Scan(&one)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.Validation.WithFields(map[string]any{"user": "not a member of this workspace"})
	}
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	return nil
}

// CheckMemberOpt is CheckMember for an optional pointer.
func CheckMemberOpt(ctx context.Context, q Querier, tenantID string, userID *string) error {
	if userID == nil {
		return nil
	}
	return CheckMember(ctx, q, tenantID, *userID)
}
