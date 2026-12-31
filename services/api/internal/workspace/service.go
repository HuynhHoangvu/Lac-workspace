package workspace

import (
	"context"
	"errors"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/audit"
	"github.com/lark-platform/api/shared/mail"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/secret"
)

const invitationTTL = 7 * 24 * time.Hour

// UserDirectory lets workspace resolve identity data without touching the iam
// tables directly (ADR 0001). Implemented by iam.Service.
type UserDirectory interface {
	EmailByUserID(ctx context.Context, userID string) (string, error)
}

// InvitePolicy lets the admin console restrict invitations (allowed email
// domains, guest switch, whether plain members may invite). Implemented by
// admin.Service.
type InvitePolicy interface {
	CheckInvite(ctx context.Context, email, role string) error
	MembersCanInvite(ctx context.Context) bool
}

type Service struct {
	store       *store
	dir         UserDirectory
	mail        mail.Sender
	audit       *audit.Recorder
	web         string
	policy      InvitePolicy
	setProducts func(ctx context.Context, products map[string]bool) error
	// leaving may refuse a removal, for example because the person still looks after customers.
	leaving func(ctx context.Context, userID string) error
}

// OnLeave registers the check run before someone is removed.
func (s *Service) OnLeave(check func(ctx context.Context, userID string) error) { s.leaving = check }

// MemberRole implements authz.MembershipResolver.
func (s *Service) MemberRole(ctx context.Context, tenantID, userID string) (string, error) {
	return s.store.memberRole(ctx, tenantID, userID)
}

// AddServiceMember attaches a shadow principal (API key / bot) to a tenant.
// Implements platform.MembershipWriter.
func (s *Service) AddServiceMember(ctx context.Context, tenantID, userID, role string) error {
	switch role {
	case "OWNER", "ADMIN", "MEMBER", "GUEST":
	default:
		role = "MEMBER"
	}
	return s.store.upsertMembership(ctx, tenantID, userID, role)
}

var slugRe = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$`)

// CreateTenant creates a workspace, makes the caller its OWNER and opens the apps they asked for.
func (s *Service) CreateTenant(ctx context.Context, name, slug string, products map[string]bool) (Tenant, error) {
	slug = strings.ToLower(strings.TrimSpace(slug))
	if !slugRe.MatchString(slug) {
		return Tenant{}, apperr.Validation.WithFields(map[string]any{"slug": "3-40 chars, a-z 0-9 -"})
	}
	uid := reqctx.UserID(ctx)
	t, err := s.store.createTenantWithOwner(ctx, name, slug, uid)
	if err != nil {
		return Tenant{}, err
	}
	// Audit within the new tenant scope.
	tctx := reqctx.WithTenant(ctx, reqctx.Tenant{ID: t.ID, Role: "OWNER"})
	s.audit.Record(tctx, "workspace.created", "workspace", t.ID, map[string]any{"slug": slug})
	if len(products) > 0 && s.setProducts != nil {
		// The workspace exists by now. Failing here leaves every app on, which the owner can change.
		if err := s.setProducts(tctx, products); err != nil {
			slog.ErrorContext(ctx, "apps not set for the new workspace", "tenant", t.ID, "err", err)
		}
	}
	return t, nil
}

func (s *Service) ListMyTenants(ctx context.Context) ([]Tenant, error) {
	return s.store.listTenantsForUser(ctx, reqctx.UserID(ctx))
}

func (s *Service) GetTenant(ctx context.Context) (Tenant, error) {
	return s.store.tenantByID(ctx, reqctx.TenantID(ctx))
}

func (s *Service) UpdateTenant(ctx context.Context, name string, logo *string) (Tenant, error) {
	t, err := s.store.updateTenant(ctx, reqctx.TenantID(ctx), name, logo)
	if err != nil {
		return Tenant{}, err
	}
	s.audit.Record(ctx, "workspace.updated", "workspace", t.ID, nil)
	return t, nil
}

func (s *Service) ListMembers(ctx context.Context) ([]Member, error) {
	return s.store.listMembers(ctx, reqctx.TenantID(ctx))
}

// InviteMember creates a pending invitation and emails the link. Only ADMIN,
// MEMBER and GUEST roles can be granted this way (an OWNER is transferred, not
// invited).
func (s *Service) InviteMember(ctx context.Context, email, role string) (Invitation, error) {
	role = strings.ToUpper(role)
	switch role {
	case "ADMIN", "MEMBER", "GUEST":
	default:
		return Invitation{}, apperr.Validation.WithFields(map[string]any{"role": "ADMIN|MEMBER|GUEST"})
	}
	if s.policy != nil {
		if err := s.policy.CheckInvite(ctx, email, role); err != nil {
			return Invitation{}, err
		}
	}
	tid := reqctx.TenantID(ctx)
	if full, err := s.store.seatsFull(ctx, tid); err != nil {
		return Invitation{}, apperr.Internal.WithCause(err)
	} else if full {
		return Invitation{}, errSeatLimit
	}
	raw := secret.NewToken()
	inv, err := s.store.createInvitation(ctx, tid, strings.ToLower(email), role,
		secret.Hash(raw), reqctx.UserID(ctx), invitationTTL)
	if err != nil {
		return Invitation{}, err
	}
	link := s.web + "/invitations/" + raw + "/accept"
	_ = s.mail.Send(ctx, mail.Message{To: email, Subject: "Bạn được mời vào không gian làm việc trên Lạc",
		Body: "Mở liên kết này để tham gia:\n" + link})
	s.audit.Record(ctx, "member.invited", "invitation", inv.ID, map[string]any{"email": email, "role": role})
	return inv, nil
}

// AcceptInvitation consumes an invitation token for the authenticated caller.
// The caller's email must match the invited address.
func (s *Service) AcceptInvitation(ctx context.Context, rawToken string) (string, error) {
	uid := reqctx.UserID(ctx)
	callerEmail, err := s.dir.EmailByUserID(ctx, uid)
	if err != nil {
		return "", err
	}
	inv, err := s.store.consumeInvitation(ctx, secret.Hash(rawToken))
	if err != nil {
		return "", err
	}
	if !strings.EqualFold(callerEmail, inv.Email) {
		return "", apperr.Forbidden.WithFields(map[string]any{"email": "mismatch"})
	}
	if err := s.store.upsertMembership(ctx, inv.TenantID, uid, inv.Role); err != nil {
		if errors.Is(err, errSeatLimit) {
			return "", errSeatLimit
		}
		return "", apperr.Internal.WithCause(err)
	}
	s.audit.Record(reqctx.WithTenant(ctx, reqctx.Tenant{ID: inv.TenantID, Role: inv.Role}),
		"member.joined", "user", uid, map[string]any{"role": inv.Role})
	return inv.TenantID, nil
}

// UpdateMemberRole changes another member's role. Callers may not change their
// own role, and the last remaining OWNER may not be demoted.
func (s *Service) UpdateMemberRole(ctx context.Context, targetUserID, role string) error {
	role = strings.ToUpper(role)
	switch role {
	case "OWNER", "ADMIN", "MEMBER", "GUEST":
	default:
		return apperr.Validation.WithFields(map[string]any{"role": "OWNER|ADMIN|MEMBER|GUEST"})
	}
	tid := reqctx.TenantID(ctx)
	if targetUserID == reqctx.UserID(ctx) {
		return apperr.Forbidden.WithFields(map[string]any{"target": "cannot change own role"})
	}
	if role != "OWNER" {
		if err := s.guardLastOwner(ctx, tid, targetUserID); err != nil {
			return err
		}
	}
	if err := s.store.updateMemberRole(ctx, tid, targetUserID, role); err != nil {
		return err
	}
	s.audit.Record(ctx, "membership.role_changed", "user", targetUserID, map[string]any{"role": role})
	return nil
}

// RemoveMember deactivates a membership. The last OWNER cannot be removed.
func (s *Service) RemoveMember(ctx context.Context, targetUserID string) error {
	tid := reqctx.TenantID(ctx)
	if targetUserID == reqctx.UserID(ctx) {
		return apperr.Forbidden.WithFields(map[string]any{"target": "use leave, not remove"})
	}
	if err := s.guardLastOwner(ctx, tid, targetUserID); err != nil {
		return err
	}
	if s.leaving != nil {
		if err := s.leaving(ctx, targetUserID); err != nil {
			return err
		}
	}
	if err := s.store.removeMember(ctx, tid, targetUserID); err != nil {
		return err
	}
	s.audit.Record(ctx, "member.removed", "user", targetUserID, nil)
	return nil
}

func (s *Service) guardLastOwner(ctx context.Context, tid, targetUserID string) error {
	role, err := s.store.memberRole(ctx, tid, targetUserID)
	if err != nil {
		return err
	}
	if role != "OWNER" {
		return nil
	}
	n, err := s.store.countOwners(ctx, tid)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if n <= 1 {
		return apperr.Conflict.WithFields(map[string]any{"owner": "workspace must keep at least one owner"})
	}
	return nil
}

// ── departments ───────────────────────────────────────────────────────────

func (s *Service) CreateDepartment(ctx context.Context, parentID *string, name string) (Department, error) {
	d, err := s.store.createDepartment(ctx, reqctx.TenantID(ctx), parentID, name)
	if err != nil {
		return Department{}, err
	}
	s.audit.Record(ctx, "department.created", "department", d.ID, nil)
	return d, nil
}

func (s *Service) ListDepartments(ctx context.Context) ([]Department, error) {
	return s.store.listDepartments(ctx, reqctx.TenantID(ctx))
}

// UpdateDepartment renames a department and/or reparents it. parentID is
// distinguished three ways: nil pointer = leave parent unchanged; pointer to ""
// = move to root; pointer to an id = move under that department.
func (s *Service) UpdateDepartment(ctx context.Context, deptID string, name string, parentID *string) (Department, error) {
	tid := reqctx.TenantID(ctx)
	d, err := s.store.renameDepartment(ctx, tid, deptID, name)
	if err != nil {
		return Department{}, err
	}
	if parentID != nil {
		var np *string
		if *parentID != "" {
			np = parentID
		}
		d, err = s.store.moveDepartment(ctx, tid, deptID, np)
		if err != nil {
			return Department{}, err
		}
	}
	s.audit.Record(ctx, "department.updated", "department", deptID, nil)
	return d, nil
}

// MemberMayInvite reports whether a MEMBER caller may invite under the
// workspace policy. Members can only invite MEMBER or GUEST.
func (s *Service) MemberMayInvite(ctx context.Context, role string) bool {
	t, _ := reqctx.TenantFrom(ctx)
	if t.Role != "MEMBER" || s.policy == nil || !s.policy.MembersCanInvite(ctx) {
		return false
	}
	return role == "MEMBER" || role == "GUEST"
}

// DeleteDepartment removes a leaf department; its member links go with it.
func (s *Service) DeleteDepartment(ctx context.Context, deptID string) error {
	if err := s.store.deleteDepartment(ctx, reqctx.TenantID(ctx), deptID); err != nil {
		return err
	}
	s.audit.Record(ctx, "department.deleted", "department", deptID, nil)
	return nil
}

func (s *Service) RemoveUserFromDepartment(ctx context.Context, deptID, userID string) error {
	if err := s.store.removeUserFromDepartment(ctx, reqctx.TenantID(ctx), deptID, userID); err != nil {
		return err
	}
	s.audit.Record(ctx, "department.member_removed", "department", deptID, map[string]any{"user_id": userID})
	return nil
}

// SetDepartmentRole makes a member head, deputy or plain member of a department.
func (s *Service) SetDepartmentRole(ctx context.Context, deptID, userID, role string) error {
	switch role {
	case "HEAD", "DEPUTY", "MEMBER":
	default:
		return apperr.Validation.WithFields(map[string]any{"role": "HEAD|DEPUTY|MEMBER"})
	}
	if err := s.store.setDepartmentRole(ctx, reqctx.TenantID(ctx), deptID, userID, role); err != nil {
		return err
	}
	s.audit.Record(ctx, "department.role_changed", "department", deptID, map[string]any{"user_id": userID, "role": role})
	return nil
}

// SetHR turns the HR flag on or off. HR opens attendance and leave for the whole company.
func (s *Service) SetHR(ctx context.Context, userID string, on bool) error {
	if err := s.store.setHR(ctx, reqctx.TenantID(ctx), userID, on); err != nil {
		return err
	}
	s.audit.Record(ctx, "membership.hr_changed", "user", userID, map[string]any{"is_hr": on})
	return nil
}

func (s *Service) ListDepartmentMembers(ctx context.Context) ([]DepartmentMember, error) {
	return s.store.listDepartmentMembers(ctx, reqctx.TenantID(ctx))
}

func (s *Service) AssignUserToDepartment(ctx context.Context, deptID, userID string) error {
	if _, err := s.store.memberRole(ctx, reqctx.TenantID(ctx), userID); err != nil {
		return apperr.BadRequest.WithFields(map[string]any{"user_id": "not a workspace member"})
	}
	return s.store.assignUserToDepartment(ctx, reqctx.TenantID(ctx), deptID, userID)
}
