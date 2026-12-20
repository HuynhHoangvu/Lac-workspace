// Package authz is the single place authorization decisions are made
// (blueprint §10). Modules call Can before every mutation and before returning
// lists. Rule order:
//
//  1. resolve the caller's role in the active tenant (done by RequireTenant);
//  2. an explicit deny in resource_permissions always wins;
//  3. an explicit allow in resource_permissions grants access;
//  4. otherwise fall back to the static role -> action matrix.
package authz

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

type Action string

// Workspace / IAM actions (Phase 1). Feature modules add their own constants.
const (
	WorkspaceRead    Action = "workspace.read"
	WorkspaceUpdate  Action = "workspace.update"
	WorkspaceDelete  Action = "workspace.delete"
	MemberInvite     Action = "member.invite"
	MemberManage     Action = "member.manage" // change role / remove
	DepartmentManage Action = "department.manage"
	AuditRead        Action = "audit.read"
)

// Resource identifies the object an action targets. A zero ID means the action
// is tenant-scoped rather than tied to a specific row.
type Resource struct {
	Type string
	ID   string
}

func TenantScoped() Resource { return Resource{Type: "workspace"} }

// roleMatrix is the default grant table. "*" means every action.
var roleMatrix = map[string]map[Action]bool{
	"OWNER": {"*": true},
	"ADMIN": {
		WorkspaceRead: true, WorkspaceUpdate: true,
		MemberInvite: true, MemberManage: true,
		DepartmentManage: true, AuditRead: true,
	},
	"MEMBER": {
		WorkspaceRead: true,
	},
	"GUEST": {
		WorkspaceRead: true,
	},
}

// Checker resolves permissions against the database.
type Checker struct {
	db *pgxpool.Pool
}

func NewChecker(db *pgxpool.Pool) *Checker { return &Checker{db: db} }

// Can returns nil when the caller in ctx may perform action on res, otherwise an
// *apperr.Error (Unauthorized when no tenant is scoped, Forbidden otherwise).
func (c *Checker) Can(ctx context.Context, action Action, res Resource) error {
	t, ok := reqctx.TenantFrom(ctx)
	if !ok || t.ID == "" {
		return apperr.Unauthorized
	}

	// Explicit resource grants take precedence over the role matrix.
	if res.ID != "" {
		effect, err := c.explicitEffect(ctx, t, action, res)
		if err != nil {
			return apperr.Internal.WithCause(err)
		}
		switch effect {
		case "deny":
			return apperr.Forbidden
		case "allow":
			return nil
		}
	}

	if roleAllows(t.Role, action) {
		return nil
	}
	return apperr.Forbidden
}

func roleAllows(role string, action Action) bool {
	m, ok := roleMatrix[role]
	if !ok {
		return false
	}
	return m["*"] || m[action]
}

// explicitEffect returns "allow", "deny" or "" for the most specific matching
// grant (user > department > role, exact action > wildcard).
func (c *Checker) explicitEffect(ctx context.Context, t reqctx.Tenant, action Action, res Resource) (string, error) {
	const q = `
		SELECT effect
		FROM resource_permissions
		WHERE tenant_id = $1
		  AND resource_type = $2
		  AND resource_id = $3
		  AND action IN ($4, '*')
		  AND (
		        (subject_type = 'user' AND subject_id = $5)
		     OR (subject_type = 'role' AND subject_id = $6)
		     OR (subject_type = 'department' AND subject_id IN (
		            SELECT department_id FROM department_members
		            WHERE tenant_id = $1 AND user_id = $5))
		      )
		ORDER BY
		  CASE subject_type WHEN 'user' THEN 0 WHEN 'department' THEN 1 ELSE 2 END,
		  CASE action WHEN '*' THEN 1 ELSE 0 END,
		  CASE effect WHEN 'deny' THEN 0 ELSE 1 END
		LIMIT 1`

	var effect string
	err := c.db.QueryRow(ctx, q,
		t.ID, res.Type, res.ID, string(action), reqctx.UserID(ctx), t.Role,
	).Scan(&effect)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return effect, err
}
