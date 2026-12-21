// Package orgtree answers "who leads whom" from the department tree: a head or deputy leads the
// people of their department and of every department below it. HR is a company-wide flag.
package orgtree

import (
	"context"
	"slices"
	"sort"

	"github.com/jackc/pgx/v5"
)

// Querier is satisfied by *pgxpool.Pool and pgx.Tx.
type Querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// subtree is true when department d is department l or sits below it (paths hold ancestor ids).
const subtree = `(d.id = l.id OR (d.path || '/') LIKE (CASE WHEN l.path = '' THEN l.id ELSE l.path || '/' || l.id END) || '/%')`

// ManagersOf returns the nearest leaders above userID: the heads and deputies of the user's own
// departments, or, when those have none (or only the user), of the closest ancestor that has one.
// Empty when nobody leads the user; callers then fall back to admins.
func ManagersOf(ctx context.Context, q Querier, tenantID, userID string) ([]string, error) {
	return ManagersAt(ctx, q, tenantID, userID, 1)
}

// ManagersAt is ManagersOf for the level-th leader up: 1 is the nearest, 2 the one above them.
// Past the top of the tree it returns the highest leaders there are.
func ManagersAt(ctx context.Context, q Querier, tenantID, userID string, level int) ([]string, error) {
	rows, err := q.Query(ctx, `
		WITH mine AS (
			SELECT d.id, d.path FROM department_members dm JOIN departments d ON d.id = dm.department_id
			WHERE dm.tenant_id = $1 AND dm.user_id = $2),
		chain AS (
			SELECT id AS dept, 0 AS up FROM mine
			UNION ALL
			SELECT a.anc, cardinality(string_to_array(m.path, '/')) - a.ord + 1
			FROM mine m, unnest(string_to_array(NULLIF(m.path, ''), '/')) WITH ORDINALITY AS a(anc, ord))
		SELECT dm.user_id, min(c.up)
		FROM chain c
		JOIN department_members dm ON dm.department_id = c.dept AND dm.role <> 'MEMBER' AND dm.user_id <> $2
		JOIN memberships ms ON ms.tenant_id = $1 AND ms.user_id = dm.user_id AND ms.status = 'active'
		GROUP BY dm.user_id`, tenantID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byUp := map[int][]string{}
	for rows.Next() {
		var uid string
		var up int
		if err := rows.Scan(&uid, &up); err != nil {
			return nil, err
		}
		byUp[up] = append(byUp[up], uid)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	ups := make([]int, 0, len(byUp))
	for up := range byUp {
		ups = append(ups, up)
	}
	if len(ups) == 0 {
		return []string{}, nil
	}
	sort.Ints(ups)
	return byUp[ups[min(max(level, 1), len(ups))-1]], nil
}

// DeptHeads returns the heads of one department, or its deputies when it has no head.
func DeptHeads(ctx context.Context, q Querier, tenantID, deptID string) ([]string, error) {
	return ids(ctx, q, `
		SELECT dm.user_id FROM department_members dm
		JOIN memberships ms ON ms.tenant_id = $1 AND ms.user_id = dm.user_id AND ms.status = 'active'
		WHERE dm.tenant_id = $1 AND dm.department_id = $2 AND dm.role = (
			SELECT CASE WHEN bool_or(role = 'HEAD') THEN 'HEAD' ELSE 'DEPUTY' END
			FROM department_members WHERE tenant_id = $1 AND department_id = $2)`, tenantID, deptID)
}

// InDepartments reports whether the user belongs to one of deptIDs or to a department below them.
func InDepartments(ctx context.Context, q Querier, tenantID, userID string, deptIDs []string) (bool, error) {
	people, err := DepartmentUsers(ctx, q, tenantID, deptIDs)
	return slices.Contains(people, userID), err
}

// Manages reports whether managerID heads (or deputises) a department that holds userID.
func Manages(ctx context.Context, q Querier, tenantID, managerID, userID string) (bool, error) {
	var ok bool
	err := q.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM department_members lead
			JOIN departments l ON l.id = lead.department_id
			JOIN department_members dm ON dm.tenant_id = $1 AND dm.user_id = $3
			JOIN departments d ON d.id = dm.department_id
			WHERE lead.tenant_id = $1 AND lead.user_id = $2 AND lead.role <> 'MEMBER' AND `+subtree+`)`,
		tenantID, managerID, userID).Scan(&ok)
	return ok, err
}

// ManagedUsers lists everyone in the departments managerID leads, sub-departments included.
func ManagedUsers(ctx context.Context, q Querier, tenantID, managerID string) ([]string, error) {
	return ids(ctx, q, `
		SELECT DISTINCT dm.user_id FROM department_members lead
		JOIN departments l ON l.id = lead.department_id
		JOIN departments d ON d.tenant_id = $1
		JOIN department_members dm ON dm.department_id = d.id
		WHERE lead.tenant_id = $1 AND lead.user_id = $2 AND lead.role <> 'MEMBER' AND `+subtree, tenantID, managerID)
}

// DepartmentUsers lists the active members of the given departments and of all departments below.
func DepartmentUsers(ctx context.Context, q Querier, tenantID string, deptIDs []string) ([]string, error) {
	return ids(ctx, q, `
		SELECT DISTINCT dm.user_id FROM departments l
		JOIN departments d ON d.tenant_id = $1
		JOIN department_members dm ON dm.department_id = d.id
		JOIN memberships ms ON ms.tenant_id = $1 AND ms.user_id = dm.user_id AND ms.status = 'active'
		WHERE l.tenant_id = $1 AND l.id = ANY($2) AND `+subtree, tenantID, deptIDs)
}

// Leads reports whether the user heads or deputises any department.
func Leads(ctx context.Context, q Querier, tenantID, userID string) (bool, error) {
	var ok bool
	err := q.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM department_members
		WHERE tenant_id = $1 AND user_id = $2 AND role <> 'MEMBER')`, tenantID, userID).Scan(&ok)
	return ok, err
}

// IsHR reports whether the user carries the HR flag in this workspace.
func IsHR(ctx context.Context, q Querier, tenantID, userID string) (bool, error) {
	var ok bool
	err := q.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM memberships
		WHERE tenant_id = $1 AND user_id = $2 AND status = 'active' AND is_hr)`, tenantID, userID).Scan(&ok)
	return ok, err
}

// HRUsers lists the active HR members; Admins the active owners and admins.
func HRUsers(ctx context.Context, q Querier, tenantID string) ([]string, error) {
	return ids(ctx, q, `SELECT user_id FROM memberships WHERE tenant_id = $1 AND status = 'active' AND is_hr`, tenantID)
}

func Admins(ctx context.Context, q Querier, tenantID string) ([]string, error) {
	return ids(ctx, q, `SELECT user_id FROM memberships WHERE tenant_id = $1 AND status = 'active' AND role IN ('OWNER', 'ADMIN')`, tenantID)
}

func ids(ctx context.Context, q Querier, sql string, args ...any) ([]string, error) {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// LeadsDept reports whether the user heads or deputises deptID or a department above it.
func LeadsDept(ctx context.Context, q Querier, tenantID, userID, deptID string) (bool, error) {
	var ok bool
	err := q.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM department_members lead
			JOIN departments l ON l.id = lead.department_id
			JOIN departments d ON d.tenant_id = $1 AND d.id = $3
			WHERE lead.tenant_id = $1 AND lead.user_id = $2 AND lead.role <> 'MEMBER' AND `+subtree+`)`,
		tenantID, userID, deptID).Scan(&ok)
	return ok, err
}
