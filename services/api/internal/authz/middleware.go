package authz

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/secret"
)

// SessionResolver turns a session cookie value into an identity. Implemented by
// the iam module so authz never imports it.
type SessionResolver interface {
	ResolveSession(ctx context.Context, tokenHash string) (reqctx.Identity, error)
}

// MembershipResolver returns a user's role in a tenant, or an error if they are
// not an active member. Implemented by the workspace module.
type MembershipResolver interface {
	MemberRole(ctx context.Context, tenantID, userID string) (string, error)
}

// BearerResolver turns an "Authorization: Bearer <token>" value into a principal
// identity plus the tenant it is bound to. Implemented by the platform module.
// Optional — leave nil to disable API-key / bot auth.
type BearerResolver interface {
	ResolvePrincipal(ctx context.Context, token string) (ident reqctx.Identity, tenantID string, err error)
}

// Middleware bundles the auth gates so main can wire them once.
type Middleware struct {
	CookieName string
	Sessions   SessionResolver
	Members    MembershipResolver
	Bearer     BearerResolver // optional
	UserBearer BearerResolver // optional mobile/user bearer resolver
}

// refusal answers denied only when the lookup itself said no. A database that is down or restarting
// is not a reason to tell people their session is over, which would sign them out.
func refusal(err error, denied *apperr.Error) *apperr.Error {
	var e *apperr.Error
	if errors.As(err, &e) {
		return denied
	}
	return apperr.Unavailable.WithCause(err)
}

// RequireAuth rejects the request unless it carries a valid session cookie or a
// valid bearer token. A bearer principal is also bound to its tenant here (it
// has no workspace header to send).
func (m *Middleware) RequireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if tok := bearerToken(r); tok != "" && (m.UserBearer != nil || m.Bearer != nil) {
			var ident reqctx.Identity
			var tenantID string
			var err error = apperr.Unauthorized
			if m.UserBearer != nil {
				ident, tenantID, err = m.UserBearer.ResolvePrincipal(r.Context(), tok)
			}
			if errors.Is(err, apperr.Unauthorized) && m.Bearer != nil {
				ident, tenantID, err = m.Bearer.ResolvePrincipal(r.Context(), tok)
			}
			if err != nil {
				httpx.Fail(w, r, refusal(err, apperr.Unauthorized))
				return
			}
			ctx := reqctx.WithIdentity(r.Context(), ident)
			if tenantID != "" {
				if role, err := m.Members.MemberRole(ctx, tenantID, ident.UserID); err == nil {
					ctx = reqctx.WithTenant(ctx, reqctx.Tenant{ID: tenantID, Role: role})
				}
			}
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}

		c, err := r.Cookie(m.CookieName)
		if err != nil || c.Value == "" {
			httpx.Fail(w, r, apperr.Unauthorized)
			return
		}
		ident, err := m.Sessions.ResolveSession(r.Context(), secret.Hash(c.Value))
		if err != nil {
			httpx.Fail(w, r, refusal(err, apperr.Unauthorized))
			return
		}
		next.ServeHTTP(w, r.WithContext(reqctx.WithIdentity(r.Context(), ident)))
	})
}

// guestWrites is everything a GUEST may change. Guests take part in what they were invited to
// (talk, answer, look after their own inbox) but create, edit and delete nothing else. It is a list
// of what is allowed, so a new route is closed to guests until it is added here.
var guestWrites = regexp.MustCompile(`^/api/v1/(` + strings.Join([]string{
	`conversations/[^/]+/(messages|read|typing)`,
	`messages/[^/]+(/reactions)?`,
	`files/?`,
	`files/[^/]+/confirm`,
	`calendar/events/[^/]+/rsvp`,
	`documents/[^/]+/collab-token`,
	`forms/[^/]+/responses`,
	`meetings/[^/]+/token`,
	`notifications/.+`,
}, "|") + `)$`)

func guestMayNot(r *http.Request, role string) bool {
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return false
	}
	return role == "GUEST" && !guestWrites.MatchString(r.URL.Path)
}

// RequireTenant resolves the active workspace from the {workspaceID} URL param
// or the X-Workspace-Id header, then loads the caller's role. A bearer principal
// already has its tenant set by RequireAuth, so this passes through.
func (m *Middleware) RequireTenant(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if t, ok := reqctx.TenantFrom(r.Context()); ok {
			if guestMayNot(r, t.Role) {
				httpx.Fail(w, r, apperr.Forbidden)
				return
			}
			next.ServeHTTP(w, r)
			return
		}
		ident, ok := reqctx.IdentityFrom(r.Context())
		if !ok {
			httpx.Fail(w, r, apperr.Unauthorized)
			return
		}
		tid := chi.URLParam(r, "workspaceID")
		if tid == "" {
			tid = strings.TrimSpace(r.Header.Get("X-Workspace-Id"))
		}
		if tid == "" {
			// WebSocket upgrades can't set custom headers — allow a query param.
			tid = strings.TrimSpace(r.URL.Query().Get("workspace"))
		}
		if tid == "" {
			httpx.Fail(w, r, apperr.BadRequest.WithFields(map[string]any{"workspace": "required"}))
			return
		}
		role, err := m.Members.MemberRole(r.Context(), tid, ident.UserID)
		if err != nil {
			// Not a member -> 404, not 403: don't reveal the tenant exists.
			httpx.Fail(w, r, refusal(err, apperr.NotFound))
			return
		}
		if guestMayNot(r, role) {
			httpx.Fail(w, r, apperr.Forbidden)
			return
		}
		ctx := reqctx.WithTenant(r.Context(), reqctx.Tenant{ID: tid, Role: role})
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// ScopeByMethod gates a whole module on "<resource>.read" for safe methods and
// "<resource>.write" for mutations. Human sessions are never scope-limited.
func ScopeByMethod(resource string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ident, _ := reqctx.IdentityFrom(r.Context())
			scope := resource + ".read"
			if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
				scope = resource + ".write"
			}
			if !ident.HasScope(scope) {
				httpx.Fail(w, r, apperr.Forbidden.WithFields(map[string]any{"scope": scope}))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequireScope gates a route on a bearer principal's scope. Human sessions pass
// unconditionally (they are not scope-limited).
func RequireScope(scope string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ident, ok := reqctx.IdentityFrom(r.Context())
			if !ok {
				httpx.Fail(w, r, apperr.Unauthorized)
				return
			}
			if !ident.HasScope(scope) {
				httpx.Fail(w, r, apperr.Forbidden.WithFields(map[string]any{"scope": scope}))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func bearerToken(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && strings.EqualFold(h[:7], "Bearer ") {
		return strings.TrimSpace(h[7:])
	}
	if strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		return strings.TrimSpace(r.URL.Query().Get("token"))
	}
	return ""
}
