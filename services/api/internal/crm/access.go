package crm

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/reqctx"
)

// This file is the only place that decides who may see or change CRM data. Lists, details, search,
// reports, exports and reminders all go through Access and the `visible` clause below.

// Policy is the workspace's CRM rules (tenant_settings.crm). Missing fields keep their default.
type Policy struct {
	See         string `json:"see" validate:"oneof=own dept all"` // what a seller sees
	LeadExport  bool   `json:"lead_export"`
	LeadDelete  bool   `json:"lead_delete"`
	MaskPhone   bool   `json:"mask_phone"` // hide phone digits from viewers
	AdminSees   bool   `json:"admin_sees"` // only the workspace owner may change this one
	RequireNext bool   `json:"require_next"`
	IdleDays    int    `json:"idle_days" validate:"min=1,max=90"`
	RemindHour  int    `json:"remind_hour" validate:"min=6,max=20"`
}

func defaultPolicy() Policy {
	return Policy{See: "own", MaskPhone: true, AdminSees: true, IdleDays: 7, RemindHour: 8}
}

// Access is what one person may do in the CRM.
type Access struct {
	UserID string
	Role   string // owner, admin, lead, seller, viewer, or "" for none
	// See and Edit list the people whose customers are open to this person; All* means everyone's.
	See, Edit       []string
	SeeAll, EditAll bool
	Unassigned      bool // also sees and hands out customers nobody owns yet
	Export, Delete  bool
	Stages          bool // may change stages and targets
	Configure       bool // may change policy and roles
	MaskPhone       bool
	Policy          Policy
}

var (
	errNoAccess = apperr.New(http.StatusForbidden, "FORBIDDEN", "Bạn chưa được giao vai trò trong Khách hàng. Hãy hỏi quản trị viên.")
	errAdminOff = apperr.New(http.StatusForbidden, "FORBIDDEN", "Chủ công ty đã tắt quyền xem khách của Quản trị.")
	errNotYours = apperr.New(http.StatusForbidden, "FORBIDDEN", "Bạn chỉ sửa được khách do mình hoặc nhóm mình phụ trách.")
)

// Sells reports whether customers may be put in this person's name.
func (a Access) Sells() bool { return a.Role != "" && a.Role != "viewer" }

func (a Access) leads() bool { return a.Role == "lead" || a.EditAll }

// canEdit is about the customer's owner; ownerID nil is a customer nobody owns yet.
func (a Access) canEdit(ownerID *string) bool {
	if a.EditAll {
		return true
	}
	if ownerID == nil {
		return a.Unassigned
	}
	return slices.Contains(a.Edit, *ownerID)
}

// visible limits crm_customers c to what an Access may see. It takes the five arguments of
// Access.args as $1..$5. Someone given a task on a deal sees that customer until the task is done.
const visible = ` c.tenant_id = $1 AND c.deleted_at IS NULL AND ($2 OR c.owner_id = ANY($3) OR ($4 AND c.owner_id IS NULL)
	OR EXISTS (SELECT 1 FROM crm_tasks vt JOIN crm_deals vd ON vd.id = vt.deal_id
	           WHERE vd.customer_id = c.id AND vt.assignee_id = $5 AND vt.done_at IS NULL)) `

func (a Access) args(tenantID string, more ...any) []any {
	return append([]any{tenantID, a.SeeAll, a.See, a.Unassigned, a.UserID}, more...)
}

func (s *Service) policy(ctx context.Context, tid string) (Policy, error) {
	p := defaultPolicy()
	var raw []byte
	err := s.db.QueryRow(ctx, `SELECT crm FROM tenant_settings WHERE tenant_id = $1`, tid).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, nil
	}
	if err != nil {
		return p, apperr.Internal.WithCause(err)
	}
	if err := json.Unmarshal(raw, &p); err != nil {
		return defaultPolicy(), apperr.Internal.WithCause(err)
	}
	return p, nil
}

// accessOf works out what userID may do under policy p, from their role in the workspace, their
// CRM role and the department tree.
func (s *Service) accessOf(ctx context.Context, tid, userID string, p Policy) (Access, error) {
	a := Access{UserID: userID, Policy: p, See: []string{}, Edit: []string{}}
	var wsRole string
	var role *string
	err := s.db.QueryRow(ctx, `
		SELECT m.role, r.role FROM memberships m
		LEFT JOIN crm_roles r ON r.tenant_id = m.tenant_id AND r.user_id = m.user_id
		WHERE m.tenant_id = $1 AND m.user_id = $2 AND m.status = 'active'`, tid, userID).Scan(&wsRole, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return a, nil
	}
	if err != nil {
		return a, apperr.Internal.WithCause(err)
	}
	if wsRole == "GUEST" {
		return a, nil
	}
	a.Configure = wsRole == "OWNER" || wsRole == "ADMIN"
	a.Stages = a.Configure
	if wsRole == "OWNER" || (wsRole == "ADMIN" && p.AdminSees) {
		a.Role = map[string]string{"OWNER": "owner", "ADMIN": "admin"}[wsRole]
		a.SeeAll, a.EditAll, a.Unassigned, a.Export, a.Delete = true, true, true, true, true
		return a, nil
	}
	if role == nil {
		return a, nil
	}
	a.Role = *role
	a.SeeAll = p.See == "all"

	switch a.Role {
	case "lead":
		team, err := orgtree.ManagedUsers(ctx, s.db, tid, userID)
		if err != nil {
			return a, apperr.Internal.WithCause(err)
		}
		if !slices.Contains(team, userID) {
			team = append(team, userID)
		}
		a.See, a.Edit = team, team
		a.Unassigned, a.Stages, a.Export, a.Delete = true, true, p.LeadExport, p.LeadDelete
	case "seller", "viewer":
		if a.Role == "seller" {
			a.See, a.Edit = []string{userID}, []string{userID}
		} else {
			a.MaskPhone = p.MaskPhone
		}
		// A viewer owns no customers, so "own" would show them nothing: they get their department.
		if p.See == "dept" || (a.Role == "viewer" && !a.SeeAll) {
			mates, err := s.departmentMates(ctx, tid, userID)
			if err != nil {
				return a, err
			}
			a.See = append(mates, a.See...)
		}
	}
	return a, nil
}

func (s *Service) departmentMates(ctx context.Context, tid, userID string) ([]string, error) {
	var depts []string
	err := s.db.QueryRow(ctx, `SELECT COALESCE(array_agg(department_id), '{}') FROM department_members
		WHERE tenant_id = $1 AND user_id = $2`, tid, userID).Scan(&depts)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	mates, err := orgtree.DepartmentUsers(ctx, s.db, tid, depts)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	return mates, nil
}

// caller is the access of whoever made the request, whatever it is.
func (s *Service) caller(ctx context.Context) (Access, error) {
	p, err := s.policy(ctx, reqctx.TenantID(ctx))
	if err != nil {
		return Access{}, err
	}
	return s.accessOf(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), p)
}

// reader refuses people without a CRM role.
func (s *Service) reader(ctx context.Context) (Access, error) {
	a, err := s.caller(ctx)
	switch {
	case err != nil:
		return a, err
	case a.Role == "" && a.Configure:
		return a, errAdminOff
	case a.Role == "":
		return a, errNoAccess
	}
	return a, nil
}

// writer also refuses viewers.
func (s *Service) writer(ctx context.Context) (Access, error) {
	a, err := s.reader(ctx)
	if err == nil && !a.Sells() {
		err = apperr.Forbidden.WithMessage("Vai trò Chỉ xem không sửa được khách hàng.")
	}
	return a, err
}

func (s *Service) configurer(ctx context.Context) (Access, error) {
	a, err := s.caller(ctx)
	if err == nil && !a.Configure {
		err = apperr.Forbidden
	}
	return a, err
}

// maskPhone keeps the first four and the last three digits.
func maskPhone(p string) string {
	d := digits(p)
	if len(d) < 8 {
		return "***"
	}
	return d[:4] + " *** " + d[len(d)-3:]
}

func digits(s string) string {
	out := make([]byte, 0, len(s))
	for i := 0; i < len(s); i++ {
		if s[i] >= '0' && s[i] <= '9' {
			out = append(out, s[i])
		}
	}
	return string(out)
}

// normPhone makes "+84 903 118 224", "84903118224" and "0903.118.224" the same number.
func normPhone(s string) string {
	d := digits(s)
	if len(d) >= 11 && d[:2] == "84" {
		d = "0" + d[2:]
	}
	return d
}
