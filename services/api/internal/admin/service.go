package admin

import (
	"context"
	"strings"
	"sync"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/audit"
	"github.com/lark-platform/api/shared/mail"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/secret"
)

const invitationTTL = 7 * 24 * time.Hour

type Service struct {
	store      *store
	audit      *audit.Recorder
	mail       mail.Sender
	web        string
	cache      *settingsCache
	sessionAge sync.Map // session id -> created_at
	leaving    func(ctx context.Context, userID string) error
}

// OnLeave registers a check that may refuse a suspension, for example because the person still
// looks after customers.
func (s *Service) OnLeave(check func(ctx context.Context, userID string) error) { s.leaving = check }

// ── settings ──────────────────────────────────────────────────────────────

func (s *Service) Settings(ctx context.Context) (Settings, error) {
	return s.settings(ctx, reqctx.TenantID(ctx))
}

func (s *Service) UpdateCompany(ctx context.Context, c Company) (Settings, error) {
	c.LegalName = strings.TrimSpace(c.LegalName)
	c.Industry = strings.TrimSpace(c.Industry)
	return s.put(ctx, "company", c, "settings.company_updated", nil)
}

// UpdateProducts merges toggles for known product keys; unknown keys are rejected.
func (s *Service) UpdateProducts(ctx context.Context, patch map[string]bool) (Settings, error) {
	cur, err := s.Settings(ctx)
	if err != nil {
		return Settings{}, err
	}
	next := Products{}
	for _, k := range ProductKeys {
		next[k] = cur.Products.Enabled(k)
	}
	for k, v := range patch {
		if _, ok := next[k]; !ok {
			return Settings{}, apperr.Validation.WithFields(map[string]any{k: "unknown product"})
		}
		next[k] = v
	}
	return s.put(ctx, "products", next, "settings.products_updated", map[string]any{"changes": patch})
}

func (s *Service) UpdateSecurity(ctx context.Context, sec Security) (Settings, error) {
	domains, err := normalizeDomains(sec.InviteDomains)
	if err != nil {
		return Settings{}, err
	}
	sec.InviteDomains = domains
	return s.put(ctx, "security", sec, "settings.security_updated", map[string]any{
		"session_ttl_hours": sec.SessionTTLHours, "invite_domains": sec.InviteDomains,
		"members_can_invite": sec.MembersCanInvite, "guest_allowed": sec.GuestAllowed,
		"members_can_create_channels": sec.MembersCreateChannels,
	})
}

func (s *Service) put(ctx context.Context, column string, val any, action string, meta map[string]any) (Settings, error) {
	tid := reqctx.TenantID(ctx)
	if err := s.store.putSetting(ctx, tid, column, val, reqctx.UserID(ctx)); err != nil {
		return Settings{}, apperr.Internal.WithCause(err)
	}
	s.cache.drop(tid)
	s.audit.Record(ctx, action, "workspace", tid, meta)
	return s.settings(ctx, tid)
}

// ── overview + analytics ──────────────────────────────────────────────────

func (s *Service) Overview(ctx context.Context) (Overview, []AuditEntry, error) {
	tid := reqctx.TenantID(ctx)
	o, err := s.store.overview(ctx, tid)
	if err != nil {
		return Overview{}, nil, apperr.Internal.WithCause(err)
	}
	recent, _, err := s.store.auditLogs(ctx, tid, AuditFilter{Limit: 8})
	if err != nil {
		return Overview{}, nil, apperr.Internal.WithCause(err)
	}
	return o, recent, nil
}

func (s *Service) Analytics(ctx context.Context, days int) ([]DayPoint, error) {
	pts, err := s.store.analytics(ctx, reqctx.TenantID(ctx), days)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	return pts, nil
}

// ── invitations ───────────────────────────────────────────────────────────

func (s *Service) ListInvitations(ctx context.Context, status string) ([]Invitation, error) {
	return s.store.listInvitations(ctx, reqctx.TenantID(ctx), status)
}

func (s *Service) RevokeInvitation(ctx context.Context, invID string) error {
	if err := s.store.revokeInvitation(ctx, reqctx.TenantID(ctx), invID); err != nil {
		return err
	}
	s.audit.Record(ctx, "invitation.revoked", "invitation", invID, nil)
	return nil
}

// ResendInvitation issues a new link (the old one stops working) and resets
// the expiry.
func (s *Service) ResendInvitation(ctx context.Context, invID string) error {
	raw := secret.NewToken()
	email, err := s.store.renewInvitation(ctx, reqctx.TenantID(ctx), invID, secret.Hash(raw), time.Now().Add(invitationTTL))
	if err != nil {
		return err
	}
	link := s.web + "/invitations/" + raw + "/accept"
	_ = s.mail.Send(ctx, mail.Message{To: email, Subject: "Bạn được mời vào không gian làm việc trên Lạc",
		Body: "Mở liên kết này để tham gia:\n" + link})
	s.audit.Record(ctx, "invitation.resent", "invitation", invID, map[string]any{"email": email})
	return nil
}

// ── members ───────────────────────────────────────────────────────────────

// guardTarget enforces the rules shared by suspend and sign-out: not yourself,
// only an OWNER may act on an OWNER, and never the last active OWNER.
func (s *Service) guardTarget(ctx context.Context, target string, lastOwnerCheck bool) (role, status string, err error) {
	tid := reqctx.TenantID(ctx)
	if target == reqctx.UserID(ctx) {
		return "", "", apperr.Forbidden.WithFields(map[string]any{"target": "cannot act on yourself"})
	}
	role, status, err = s.store.memberStatusRole(ctx, tid, target)
	if err != nil {
		return "", "", err
	}
	caller, _ := reqctx.TenantFrom(ctx)
	if role == "OWNER" && caller.Role != "OWNER" {
		return "", "", apperr.Forbidden.WithFields(map[string]any{"target": "only an owner can manage an owner"})
	}
	if lastOwnerCheck && role == "OWNER" && status == "active" {
		n, err := s.store.countActiveOwners(ctx, tid)
		if err != nil {
			return "", "", apperr.Internal.WithCause(err)
		}
		if n <= 1 {
			return "", "", apperr.Conflict.WithFields(map[string]any{"owner": "workspace must keep at least one owner"})
		}
	}
	return role, status, nil
}

// SuspendMember blocks a member from the workspace (RequireTenant only admits
// active memberships) without removing their data or role.
func (s *Service) SuspendMember(ctx context.Context, target string) error {
	if _, _, err := s.guardTarget(ctx, target, true); err != nil {
		return err
	}
	if s.leaving != nil {
		if err := s.leaving(ctx, target); err != nil {
			return err
		}
	}
	if err := s.store.setMemberStatus(ctx, reqctx.TenantID(ctx), target, "active", "suspended"); err != nil {
		return err
	}
	s.audit.Record(ctx, "member.suspended", "user", target, nil)
	return nil
}

func (s *Service) ReactivateMember(ctx context.Context, target string) error {
	if _, _, err := s.guardTarget(ctx, target, false); err != nil {
		return err
	}
	if err := s.store.setMemberStatus(ctx, reqctx.TenantID(ctx), target, "suspended", "active"); err != nil {
		return err
	}
	s.audit.Record(ctx, "member.reactivated", "user", target, nil)
	return nil
}

// SignOutMember ends all of a member's sessions (web + mobile).
func (s *Service) SignOutMember(ctx context.Context, target string) (int64, error) {
	if _, _, err := s.guardTarget(ctx, target, false); err != nil {
		return 0, err
	}
	n, err := s.store.signOutUser(ctx, target)
	if err != nil {
		return 0, apperr.Internal.WithCause(err)
	}
	s.audit.Record(ctx, "member.signed_out", "user", target, map[string]any{"sessions": n})
	return n, nil
}

// ── sessions ──────────────────────────────────────────────────────────────

func (s *Service) ListSessions(ctx context.Context, userFilter string) ([]Session, error) {
	out, err := s.store.listSessions(ctx, reqctx.TenantID(ctx), userFilter)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	ident, _ := reqctx.IdentityFrom(ctx)
	for i := range out {
		out[i].Current = out[i].ID == ident.SessionID
	}
	return out, nil
}

func (s *Service) RevokeSession(ctx context.Context, sessionID string) error {
	uid, kind, role, err := s.store.sessionOwner(ctx, reqctx.TenantID(ctx), sessionID)
	if err != nil {
		return err
	}
	caller, _ := reqctx.TenantFrom(ctx)
	if role == "OWNER" && caller.Role != "OWNER" && uid != reqctx.UserID(ctx) {
		return apperr.Forbidden.WithFields(map[string]any{"target": "only an owner can manage an owner"})
	}
	if err := s.store.revokeSession(ctx, sessionID, kind); err != nil {
		return apperr.Internal.WithCause(err)
	}
	s.audit.Record(ctx, "session.revoked", "user", uid, map[string]any{"session_id": sessionID, "kind": kind})
	return nil
}

// ── audit ─────────────────────────────────────────────────────────────────

func (s *Service) AuditLogs(ctx context.Context, f AuditFilter) ([]AuditEntry, string, error) {
	if f.Limit <= 0 || f.Limit > 200 {
		f.Limit = 50
	}
	return s.store.auditLogs(ctx, reqctx.TenantID(ctx), f)
}
