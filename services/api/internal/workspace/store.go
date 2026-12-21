package workspace

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/pglock"
)

type store struct{ db *pgxpool.Pool }

type Tenant struct {
	ID        string
	Name      string
	Slug      string
	LogoURL   *string
	Status    string
	MyRole    string   // caller's role; set only by listTenantsForUser
	IsHR      bool     // listTenantsForUser only
	Leads     []string // departments the caller heads or deputises; listTenantsForUser only
	CreatedAt time.Time
	UpdatedAt time.Time
}

type DepartmentMember struct {
	DepartmentID string
	UserID       string
	Role         string
}

type Member struct {
	UserID      string
	Email       string
	DisplayName string
	Role        string
	Status      string
	JoinedAt    *time.Time
	IsHR        bool
}

type Department struct {
	ID        string
	TenantID  string
	ParentID  *string
	Name      string
	Path      string
	CreatedAt time.Time
}

type Invitation struct {
	ID        string
	TenantID  string
	Email     string
	Role      string
	Status    string
	ExpiresAt time.Time
	CreatedAt time.Time
}

func isUnique(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23505"
}

// ── tenants + owner membership (single transaction) ────────────────────────

func (s *store) createTenantWithOwner(ctx context.Context, name, slug, ownerID string) (Tenant, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return Tenant{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	t := Tenant{ID: id.New(), Name: name, Slug: slug, Status: "active"}
	err = tx.QueryRow(ctx,
		`INSERT INTO tenants (id, name, slug) VALUES ($1,$2,$3) RETURNING created_at, updated_at`,
		t.ID, name, slug).Scan(&t.CreatedAt, &t.UpdatedAt)
	if isUnique(err) {
		return Tenant{}, apperr.Conflict.WithFields(map[string]any{"slug": "taken"})
	}
	if err != nil {
		return Tenant{}, err
	}

	_, err = tx.Exec(ctx,
		`INSERT INTO memberships (id, tenant_id, user_id, role, status, joined_at)
		 VALUES ($1,$2,$3,'OWNER','active', now())`,
		id.New(), t.ID, ownerID)
	if err != nil {
		return Tenant{}, err
	}
	return t, tx.Commit(ctx)
}

func (s *store) tenantByID(ctx context.Context, tid string) (Tenant, error) {
	var t Tenant
	err := s.db.QueryRow(ctx,
		`SELECT id, name, slug, logo_url, status, created_at, updated_at FROM tenants WHERE id = $1`, tid).
		Scan(&t.ID, &t.Name, &t.Slug, &t.LogoURL, &t.Status, &t.CreatedAt, &t.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Tenant{}, apperr.NotFound
	}
	return t, err
}

func (s *store) updateTenant(ctx context.Context, tid, name string, logo *string) (Tenant, error) {
	var t Tenant
	err := s.db.QueryRow(ctx,
		`UPDATE tenants SET name=$2, logo_url=$3, updated_at=now() WHERE id=$1
		 RETURNING id, name, slug, logo_url, status, created_at, updated_at`,
		tid, name, logo).
		Scan(&t.ID, &t.Name, &t.Slug, &t.LogoURL, &t.Status, &t.CreatedAt, &t.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Tenant{}, apperr.NotFound
	}
	return t, err
}

func (s *store) listTenantsForUser(ctx context.Context, uid string) ([]Tenant, error) {
	rows, err := s.db.Query(ctx,
		`SELECT t.id, t.name, t.slug, t.logo_url, t.status, m.role, t.created_at, t.updated_at, m.is_hr,
		        ARRAY(SELECT department_id FROM department_members dm WHERE dm.tenant_id = t.id AND dm.user_id = $1 AND dm.role <> 'MEMBER')
		 FROM tenants t
		 JOIN memberships m ON m.tenant_id = t.id
		 WHERE m.user_id = $1 AND m.status = 'active'
		 ORDER BY t.created_at`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Tenant
	for rows.Next() {
		var t Tenant
		if err := rows.Scan(&t.ID, &t.Name, &t.Slug, &t.LogoURL, &t.Status, &t.MyRole, &t.CreatedAt, &t.UpdatedAt, &t.IsHR, &t.Leads); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// ── memberships ────────────────────────────────────────────────────────────

func (s *store) memberRole(ctx context.Context, tid, uid string) (string, error) {
	var role string
	err := s.db.QueryRow(ctx,
		`SELECT role FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND status='active'`, tid, uid).
		Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.NotFound
	}
	return role, err
}

func (s *store) listMembers(ctx context.Context, tid string) ([]Member, error) {
	rows, err := s.db.Query(ctx,
		`SELECT m.user_id, u.email, u.display_name, m.role, m.status, m.joined_at, m.is_hr
		 FROM memberships m JOIN users u ON u.id = m.user_id
		 WHERE m.tenant_id = $1
		 ORDER BY m.created_at`, tid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Member
	for rows.Next() {
		var m Member
		if err := rows.Scan(&m.UserID, &m.Email, &m.DisplayName, &m.Role, &m.Status, &m.JoinedAt, &m.IsHR); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *store) countOwners(ctx context.Context, tid string) (int, error) {
	var n int
	err := s.db.QueryRow(ctx,
		`SELECT count(*) FROM memberships WHERE tenant_id=$1 AND role='OWNER' AND status='active'`, tid).Scan(&n)
	return n, err
}

func (s *store) updateMemberRole(ctx context.Context, tid, uid, role string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE memberships SET role=$3 WHERE tenant_id=$1 AND user_id=$2 AND status='active'`, tid, uid, role)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) removeMember(ctx context.Context, tid, uid string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE memberships SET status='removed' WHERE tenant_id=$1 AND user_id=$2 AND status='active'`, tid, uid)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

// errSeatLimit is returned when the workspace has no purchased seat left.
var errSeatLimit = apperr.New(http.StatusPaymentRequired, "SEAT_LIMIT", "No seats left: buy more seats in billing")

// defaultSeats must equal the seats_purchased default of billing_subscriptions (migration 00030),
// which applies to a tenant whose subscription row has not been created yet.
const defaultSeats = 10

const seatsSQL = `SELECT COALESCE((SELECT seats_purchased FROM billing_subscriptions WHERE tenant_id = $1), $3),
	(SELECT count(*) FROM memberships WHERE tenant_id = $1 AND status = 'active'),
	EXISTS (SELECT 1 FROM memberships WHERE tenant_id = $1 AND user_id = $2 AND status = 'active')`

// seatsFull reports whether a new member would exceed the purchased seats.
func (s *store) seatsFull(ctx context.Context, tid string) (bool, error) {
	var seats, used int
	var already bool
	if err := s.db.QueryRow(ctx, seatsSQL, tid, "", defaultSeats).Scan(&seats, &used, &already); err != nil {
		return false, err
	}
	return used >= seats, nil
}

// upsertMembership adds or reactivates a member. A user who is not yet active takes a seat, so the
// count and the insert run under a per-tenant lock: two simultaneous accepts cannot both take the last one.
func (s *store) upsertMembership(ctx context.Context, tid, uid, role string) error {
	return pglock.Tx(ctx, s.db, "seats:"+tid, func(tx pgx.Tx) error {
		var seats, used int
		var already bool
		if err := tx.QueryRow(ctx, seatsSQL, tid, uid, defaultSeats).Scan(&seats, &used, &already); err != nil {
			return err
		}
		if !already && used >= seats {
			return errSeatLimit
		}
		_, err := tx.Exec(ctx,
			`INSERT INTO memberships (id, tenant_id, user_id, role, status, joined_at)
			 VALUES ($1,$2,$3,$4,'active', now())
			 ON CONFLICT (tenant_id, user_id)
			 DO UPDATE SET role = EXCLUDED.role, status = 'active', joined_at = now()`,
			id.New(), tid, uid, role)
		return err
	})
}

// ── invitations ───────────────────────────────────────────────────────────

func (s *store) createInvitation(ctx context.Context, tid, email, role, tokenHash, invitedBy string, ttl time.Duration) (Invitation, error) {
	inv := Invitation{ID: id.New(), TenantID: tid, Email: email, Role: role, Status: "pending",
		ExpiresAt: time.Now().Add(ttl)}
	err := s.db.QueryRow(ctx,
		`INSERT INTO invitations (id, tenant_id, email, role, token_hash, invited_by, expires_at)
		 VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING created_at`,
		inv.ID, tid, email, role, tokenHash, invitedBy, inv.ExpiresAt).Scan(&inv.CreatedAt)
	if isUnique(err) {
		return Invitation{}, apperr.Conflict.WithFields(map[string]any{"email": "already_invited"})
	}
	return inv, err
}

func (s *store) consumeInvitation(ctx context.Context, tokenHash string) (Invitation, error) {
	var inv Invitation
	err := s.db.QueryRow(ctx,
		`UPDATE invitations SET status='accepted'
		 WHERE token_hash=$1 AND status='pending' AND expires_at > now()
		 RETURNING id, tenant_id, email, role, status, expires_at, created_at`, tokenHash).
		Scan(&inv.ID, &inv.TenantID, &inv.Email, &inv.Role, &inv.Status, &inv.ExpiresAt, &inv.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Invitation{}, apperr.BadRequest.WithFields(map[string]any{"token": "invalid_or_expired"})
	}
	return inv, err
}

// ── departments ───────────────────────────────────────────────────────────

func (s *store) createDepartment(ctx context.Context, tid string, parentID *string, name string) (Department, error) {
	// Path convention: a root department has path ""; a child of R has path "R";
	// a grandchild has path "R/C". So the path of a node's children is
	// childPath(node.path, node.id).
	newPath := ""
	if parentID != nil {
		p, err := s.departmentByID(ctx, tid, *parentID)
		if err != nil {
			return Department{}, apperr.BadRequest.WithFields(map[string]any{"parent_id": "not_found"})
		}
		newPath = childPath(p.Path, p.ID)
	}
	d := Department{ID: id.New(), TenantID: tid, ParentID: parentID, Name: name, Path: newPath}
	err := s.db.QueryRow(ctx,
		`INSERT INTO departments (id, tenant_id, parent_id, name, path)
		 VALUES ($1,$2,$3,$4,$5) RETURNING created_at`,
		d.ID, tid, parentID, name, newPath).Scan(&d.CreatedAt)
	return d, err
}

func childPath(parentPath, parentID string) string {
	if parentPath == "" {
		return parentID
	}
	return parentPath + "/" + parentID
}

func (s *store) departmentByID(ctx context.Context, tid, deptID string) (Department, error) {
	var d Department
	err := s.db.QueryRow(ctx,
		`SELECT id, tenant_id, parent_id, name, path, created_at
		 FROM departments WHERE id=$1 AND tenant_id=$2`, deptID, tid).
		Scan(&d.ID, &d.TenantID, &d.ParentID, &d.Name, &d.Path, &d.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Department{}, apperr.NotFound
	}
	return d, err
}

func (s *store) renameDepartment(ctx context.Context, tid, deptID, name string) (Department, error) {
	var d Department
	err := s.db.QueryRow(ctx,
		`UPDATE departments SET name=$3, updated_at=now() WHERE id=$1 AND tenant_id=$2
		 RETURNING id, tenant_id, parent_id, name, path, created_at`,
		deptID, tid, name).
		Scan(&d.ID, &d.TenantID, &d.ParentID, &d.Name, &d.Path, &d.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Department{}, apperr.NotFound
	}
	return d, err
}

// moveDepartment reparents a node and rewrites the materialised path of the
// node and all of its descendants, in one transaction. A move under the node's
// own subtree is rejected (would create a cycle).
func (s *store) moveDepartment(ctx context.Context, tid, deptID string, newParentID *string) (Department, error) {
	node, err := s.departmentByID(ctx, tid, deptID)
	if err != nil {
		return Department{}, err
	}
	oldSubtreePath := childPath(node.Path, node.ID) // prefix carried by descendants

	newParentPath := ""
	if newParentID != nil {
		if *newParentID == deptID {
			return Department{}, apperr.BadRequest.WithFields(map[string]any{"parent_id": "cannot be self"})
		}
		np, err := s.departmentByID(ctx, tid, *newParentID)
		if err != nil {
			return Department{}, apperr.BadRequest.WithFields(map[string]any{"parent_id": "not_found"})
		}
		if np.Path == oldSubtreePath || strings.HasPrefix(np.Path, oldSubtreePath+"/") {
			return Department{}, apperr.BadRequest.WithFields(map[string]any{"parent_id": "would create a cycle"})
		}
		newParentPath = childPath(np.Path, np.ID)
	}
	newSubtreePath := childPath(newParentPath, node.ID)

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return Department{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx,
		`UPDATE departments SET parent_id=$3, path=$4, updated_at=now()
		 WHERE id=$1 AND tenant_id=$2`,
		deptID, tid, newParentID, newParentPath); err != nil {
		return Department{}, err
	}
	// Descendants: replace the old subtree prefix with the new one.
	if _, err := tx.Exec(ctx,
		`UPDATE departments
		 SET path = $4 || substring(path from char_length($3) + 1), updated_at = now()
		 WHERE tenant_id = $1 AND id <> $2
		   AND (path = $3 OR path LIKE $3 || '/%')`,
		tid, deptID, oldSubtreePath, newSubtreePath); err != nil {
		return Department{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Department{}, err
	}
	return s.departmentByID(ctx, tid, deptID)
}

func (s *store) listDepartments(ctx context.Context, tid string) ([]Department, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, tenant_id, parent_id, name, path, created_at
		 FROM departments WHERE tenant_id=$1 ORDER BY path, name`, tid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Department
	for rows.Next() {
		var d Department
		if err := rows.Scan(&d.ID, &d.TenantID, &d.ParentID, &d.Name, &d.Path, &d.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *store) assignUserToDepartment(ctx context.Context, tid, deptID, uid string) error {
	// Guard: the department must belong to this tenant.
	var exists bool
	if err := s.db.QueryRow(ctx,
		`SELECT true FROM departments WHERE id=$1 AND tenant_id=$2`, deptID, tid).Scan(&exists); errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound
	} else if err != nil {
		return err
	}
	_, err := s.db.Exec(ctx,
		`INSERT INTO department_members (department_id, user_id, tenant_id)
		 VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, deptID, uid, tid)
	return err
}

// deleteDepartment removes a department that has no child departments.
func (s *store) deleteDepartment(ctx context.Context, tid, deptID string) error {
	var children int
	if err := s.db.QueryRow(ctx,
		`SELECT count(*) FROM departments WHERE tenant_id=$1 AND parent_id=$2`, tid, deptID).Scan(&children); err != nil {
		return err
	}
	if children > 0 {
		return apperr.Conflict.WithFields(map[string]any{"department": "move or delete sub-departments first"})
	}
	ct, err := s.db.Exec(ctx, `DELETE FROM departments WHERE id=$1 AND tenant_id=$2`, deptID, tid)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) setDepartmentRole(ctx context.Context, tid, deptID, uid, role string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE department_members SET role=$4 WHERE department_id=$1 AND user_id=$2 AND tenant_id=$3`, deptID, uid, tid, role)
	if err == nil && ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return err
}

func (s *store) setHR(ctx context.Context, tid, uid string, on bool) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE memberships SET is_hr=$3 WHERE tenant_id=$1 AND user_id=$2 AND status='active'`, tid, uid, on)
	if err == nil && ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return err
}

func (s *store) removeUserFromDepartment(ctx context.Context, tid, deptID, uid string) error {
	ct, err := s.db.Exec(ctx,
		`DELETE FROM department_members WHERE department_id=$1 AND user_id=$2 AND tenant_id=$3`, deptID, uid, tid)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) listDepartmentMembers(ctx context.Context, tid string) ([]DepartmentMember, error) {
	rows, err := s.db.Query(ctx,
		`SELECT department_id, user_id, role FROM department_members WHERE tenant_id=$1 ORDER BY created_at`, tid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []DepartmentMember
	for rows.Next() {
		var d DepartmentMember
		if err := rows.Scan(&d.DepartmentID, &d.UserID, &d.Role); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}
