package admin

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/reqctx"
)

// Company is the descriptive company profile shown on the Admin > Company page.
// The display name and logo stay on the tenants row (PATCH /workspaces/{id}).
type Company struct {
	LegalName    string `json:"legal_name" validate:"max=200"`
	Industry     string `json:"industry" validate:"max=120"`
	Size         string `json:"size" validate:"omitempty,oneof=1-10 11-50 51-200 201-1000 1000+"`
	ContactEmail string `json:"contact_email" validate:"omitempty,email"`
}

// Product keys the admin can toggle. Each one maps to an API module gated by
// Service.Gate (copilot is UI-only: the MCP server has its own auth).
var ProductKeys = []string{
	"chat", "docs", "base", "meetings", "calendar", "attendance", "approval", "forms",
	"minutes", "okr", "slides", "meegle", "rooms", "copilot", "automations",
	"records", "crm",
}

// Products maps a product key to whether it is enabled. Missing keys default
// to enabled so new products appear switched on for existing tenants.
type Products map[string]bool

func (p Products) Enabled(key string) bool {
	v, ok := p[key]
	return !ok || v
}

// Security is the tenant security policy.
type Security struct {
	// SessionTTLHours caps how old a login may be to access this workspace;
	// 0 means no cap beyond the global session lifetime.
	SessionTTLHours  int      `json:"session_ttl_hours" validate:"min=0,max=8760"`
	InviteDomains    []string `json:"invite_domains" validate:"max=50"`
	MembersCanInvite bool     `json:"members_can_invite"`
	GuestAllowed     bool     `json:"guest_allowed"`
	// MembersCreateChannels opens channel creation to everyone, not only admins and heads.
	MembersCreateChannels bool `json:"members_can_create_channels"`
}

func defaultSecurity() Security { return Security{GuestAllowed: true, InviteDomains: []string{}} }

// Settings is the full tenant_settings row.
type Settings struct {
	Company   Company
	Products  Products
	Security  Security
	UpdatedAt *time.Time
}

func (s Settings) productsView() map[string]bool {
	out := make(map[string]bool, len(ProductKeys))
	for _, k := range ProductKeys {
		out[k] = s.Products.Enabled(k)
	}
	return out
}

var domainRe = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`)

func normalizeDomains(in []string) ([]string, error) {
	out := make([]string, 0, len(in))
	seen := map[string]bool{}
	for _, d := range in {
		d = strings.ToLower(strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(d), "@")))
		if d == "" || seen[d] {
			continue
		}
		if !domainRe.MatchString(d) {
			return nil, apperr.Validation.WithFields(map[string]any{"invite_domains": "invalid domain: " + d})
		}
		seen[d] = true
		out = append(out, d)
	}
	return out, nil
}

// ── settings cache ────────────────────────────────────────────────────────
// Gate runs on every tenant-scoped request, so settings are cached in-process
// for a short TTL and dropped on write. Another API replica sees a change
// within cacheTTL.

const cacheTTL = 15 * time.Second

type cacheEntry struct {
	s   Settings
	exp time.Time
}

type settingsCache struct {
	mu sync.Mutex
	m  map[string]cacheEntry
}

func (c *settingsCache) get(tid string) (Settings, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.m[tid]
	if !ok || time.Now().After(e.exp) {
		return Settings{}, false
	}
	return e.s, true
}

func (c *settingsCache) put(tid string, s Settings) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.m[tid] = cacheEntry{s: s, exp: time.Now().Add(cacheTTL)}
}

func (c *settingsCache) drop(tid string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.m, tid)
}

func (s *Service) settings(ctx context.Context, tid string) (Settings, error) {
	if st, ok := s.cache.get(tid); ok {
		return st, nil
	}
	st, err := s.store.getSettings(ctx, tid)
	if err != nil {
		return Settings{}, err
	}
	s.cache.put(tid, st)
	return st, nil
}

// ── policy gate ───────────────────────────────────────────────────────────

var (
	errProductDisabled = apperr.New(http.StatusForbidden, "PRODUCT_DISABLED", "This product is disabled by your workspace admin")
	errGuestDisabled   = apperr.New(http.StatusForbidden, "GUEST_DISABLED", "Guest access is disabled in this workspace")
	errSessionExpired  = apperr.New(http.StatusUnauthorized, "SESSION_EXPIRED", "Your workspace requires you to sign in again")
)

// Gate enforces the tenant's admin settings after RequireTenant: the product
// must be enabled (product "" skips that check), guests must be allowed, and a
// human session must be younger than the tenant's session cap.
func (s *Service) Gate(product string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			t, ok := reqctx.TenantFrom(r.Context())
			if !ok {
				next.ServeHTTP(w, r)
				return
			}
			st, err := s.settings(r.Context(), t.ID)
			if err != nil {
				httpx.Fail(w, r, apperr.Internal.WithCause(err))
				return
			}
			if product != "" && !st.Products.Enabled(product) {
				httpx.Fail(w, r, errProductDisabled.WithFields(map[string]any{"product": product}))
				return
			}
			if t.Role == "GUEST" && !st.Security.GuestAllowed {
				httpx.Fail(w, r, errGuestDisabled)
				return
			}
			if st.Security.SessionTTLHours > 0 {
				ident, _ := reqctx.IdentityFrom(r.Context())
				if ident.SessionID != "" && (ident.Kind == "" || ident.Kind == "user") {
					created, err := s.sessionCreatedAt(r.Context(), ident.SessionID)
					if err == nil && time.Since(created) > time.Duration(st.Security.SessionTTLHours)*time.Hour {
						httpx.Fail(w, r, errSessionExpired)
						return
					}
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

// sessionCreatedAt is cached per session id: creation time never changes.
func (s *Service) sessionCreatedAt(ctx context.Context, sessionID string) (time.Time, error) {
	if v, ok := s.sessionAge.Load(sessionID); ok {
		return v.(time.Time), nil
	}
	t, err := s.store.sessionCreatedAt(ctx, sessionID)
	if err != nil {
		return time.Time{}, err
	}
	s.sessionAge.Store(sessionID, t)
	return t, nil
}

// ── invite policy (implements workspace.InvitePolicy) ─────────────────────

// CheckInvite enforces the invite-domain allowlist and the guest switch.
func (s *Service) CheckInvite(ctx context.Context, email, role string) error {
	st, err := s.settings(ctx, reqctx.TenantID(ctx))
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if strings.EqualFold(role, "GUEST") && !st.Security.GuestAllowed {
		return errGuestDisabled
	}
	if len(st.Security.InviteDomains) == 0 {
		return nil
	}
	at := strings.LastIndex(email, "@")
	domain := strings.ToLower(email[at+1:])
	for _, d := range st.Security.InviteDomains {
		if domain == d {
			return nil
		}
	}
	return apperr.Forbidden.WithFields(map[string]any{"email": "domain not allowed by workspace policy"})
}

// MembersCanInvite reports whether plain members may send invitations.
func (s *Service) MembersCanInvite(ctx context.Context) bool {
	st, err := s.settings(ctx, reqctx.TenantID(ctx))
	return err == nil && st.Security.MembersCanInvite
}

// MembersCanCreateChannels reports whether plain members may open company channels.
func (s *Service) MembersCanCreateChannels(ctx context.Context) bool {
	st, err := s.settings(ctx, reqctx.TenantID(ctx))
	return err == nil && st.Security.MembersCreateChannels
}

// ProductOn reports whether the workspace admin left this product enabled.
func (s *Service) ProductOn(ctx context.Context, tenantID, product string) bool {
	st, err := s.settings(ctx, tenantID)
	return err != nil || st.Products.Enabled(product)
}
