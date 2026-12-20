// Package reqctx carries the authenticated identity and the active tenant
// through the request context. Every module reads from here instead of
// re-parsing headers (blueprint §31).
package reqctx

import "context"

type ctxKey int

const (
	identityKey ctxKey = iota
	tenantKey
	ipKey
)

// Identity is the authenticated principal for the current request. Kind is
// "user" for a human session, or "apikey" / "bot" for a bearer principal — both
// of which carry a shadow UserID plus the Scopes granted to the key/bot.
type Identity struct {
	UserID    string
	SessionID string
	Kind      string   // "user" (default) | "apikey" | "bot"
	Scopes    []string // set for apikey/bot principals
}

// HasScope reports whether the principal was granted scope. Human sessions
// (Kind == "" or "user") implicitly have every scope.
func (i Identity) HasScope(scope string) bool {
	if i.Kind == "" || i.Kind == "user" {
		return true
	}
	for _, s := range i.Scopes {
		if s == scope || s == "*" {
			return true
		}
	}
	return false
}

// Tenant is the active workspace for the current request, plus the caller's
// role in it (resolved once by RequireTenant).
type Tenant struct {
	ID   string
	Role string // OWNER | ADMIN | MEMBER | GUEST
}

func WithIdentity(ctx context.Context, i Identity) context.Context {
	return context.WithValue(ctx, identityKey, i)
}

func WithTenant(ctx context.Context, t Tenant) context.Context {
	return context.WithValue(ctx, tenantKey, t)
}

// Identity returns the caller; ok is false for anonymous requests.
func IdentityFrom(ctx context.Context) (Identity, bool) {
	i, ok := ctx.Value(identityKey).(Identity)
	return i, ok
}

// UserID is a convenience for handlers that have already passed RequireAuth.
func UserID(ctx context.Context) string {
	i, _ := ctx.Value(identityKey).(Identity)
	return i.UserID
}

// TenantFrom returns the active tenant; ok is false when no workspace is scoped.
func TenantFrom(ctx context.Context) (Tenant, bool) {
	t, ok := ctx.Value(tenantKey).(Tenant)
	return t, ok
}

// TenantID is a convenience for handlers that have already passed RequireTenant.
func TenantID(ctx context.Context) string {
	t, _ := ctx.Value(tenantKey).(Tenant)
	return t.ID
}

// WithIP records the caller's client IP (set once by the HTTP stack) so audit
// entries can carry it.
func WithIP(ctx context.Context, ip string) context.Context {
	return context.WithValue(ctx, ipKey, ip)
}

// IP returns the client IP recorded by WithIP, or "".
func IP(ctx context.Context) string {
	ip, _ := ctx.Value(ipKey).(string)
	return ip
}
