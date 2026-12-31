// Package platform is the Open Platform: API keys, bots and webhooks
// (blueprint §23-27).
//
// API keys and bots are non-human principals. Each is backed by a "shadow" user
// row and a workspace membership, so it flows through exactly the same
// membership / authorization checks as a person. Scopes are an extra gate
// applied at the HTTP layer (RequireScope), so a key is never "full tenant" by
// default (blueprint §27).
package platform

import (
	"context"
	"strings"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/secret"
)

// UserProvisioner creates the shadow account behind a key/bot (iam.Service).
type UserProvisioner interface {
	ProvisionServiceUser(ctx context.Context, email, name string) (string, error)
}

// MembershipWriter attaches the shadow account to a tenant (workspace.Service).
type MembershipWriter interface {
	AddServiceMember(ctx context.Context, tenantID, userID, role string) error
}

type Service struct {
	store   *store
	users   UserProvisioner
	members MembershipWriter
	disp    *Dispatcher
}

// KnownScopes is the closed set a key/bot may be granted.
var KnownScopes = []string{
	"chat.read", "chat.write",
	"docs.read", "docs.write",
	"base.read", "base.write",
	"calendar.read", "calendar.write",
	"crm.read", "crm.write",
	"webhooks.manage",
}

func validScopes(in []string) ([]string, bool) {
	allowed := map[string]bool{}
	for _, s := range KnownScopes {
		allowed[s] = true
	}
	out := make([]string, 0, len(in))
	for _, s := range in {
		s = strings.TrimSpace(s)
		if s == "*" {
			return []string{"*"}, true
		}
		if !allowed[s] {
			return nil, false
		}
		out = append(out, s)
	}
	return out, true
}

// ── API keys ──────────────────────────────────────────────────────────────

// CreateAPIKey returns the raw key exactly once; only its hash is stored.
func (s *Service) CreateAPIKey(ctx context.Context, name string, scopes []string, role string) (APIKey, string, error) {
	tenantID := reqctx.TenantID(ctx)
	sc, ok := validScopes(scopes)
	if !ok {
		return APIKey{}, "", apperr.Validation.WithFields(map[string]any{"scopes": "unknown scope"})
	}
	shadowID, err := s.provisionPrincipal(ctx, tenantID, "key", name, nil, role)
	if err != nil {
		return APIKey{}, "", err
	}
	raw := "lark_sk_" + secret.NewToken()
	k, err := s.store.createAPIKey(ctx,
		APIKey{TenantID: tenantID, UserID: shadowID, Name: name, Prefix: raw[:16], Scopes: sc},
		secret.Hash(raw), reqctx.UserID(ctx))
	if err != nil {
		return APIKey{}, "", apperr.Internal.WithCause(err)
	}
	return k, raw, nil
}

func (s *Service) ListAPIKeys(ctx context.Context) ([]APIKey, error) {
	return s.store.listAPIKeys(ctx, reqctx.TenantID(ctx))
}

func (s *Service) RevokeAPIKey(ctx context.Context, keyID string) error {
	return s.store.revokeAPIKey(ctx, reqctx.TenantID(ctx), keyID)
}

// ── bots ──────────────────────────────────────────────────────────────────

func (s *Service) CreateBot(ctx context.Context, name string, avatar *string, scopes []string, role string) (Bot, string, error) {
	tenantID := reqctx.TenantID(ctx)
	sc, ok := validScopes(scopes)
	if !ok {
		return Bot{}, "", apperr.Validation.WithFields(map[string]any{"scopes": "unknown scope"})
	}
	shadowID, err := s.provisionPrincipal(ctx, tenantID, "bot", name, avatar, role)
	if err != nil {
		return Bot{}, "", err
	}
	raw := "lark_bot_" + secret.NewToken()
	b, err := s.store.createBot(ctx,
		Bot{TenantID: tenantID, UserID: shadowID, Name: name, AvatarURL: avatar, Scopes: sc},
		secret.Hash(raw), reqctx.UserID(ctx))
	if err != nil {
		return Bot{}, "", apperr.Internal.WithCause(err)
	}
	return b, raw, nil
}

func (s *Service) ListBots(ctx context.Context) ([]Bot, error) {
	return s.store.listBots(ctx, reqctx.TenantID(ctx))
}

func (s *Service) RevokeBot(ctx context.Context, botID string) error {
	return s.store.revokeBot(ctx, reqctx.TenantID(ctx), botID)
}

func (s *Service) provisionPrincipal(ctx context.Context, tenantID, kind, name string, _ *string, role string) (string, error) {
	if strings.TrimSpace(name) == "" {
		return "", apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	if role == "" {
		role = "MEMBER"
	}
	email := kind + "+" + id.New() + "@" + kind + "s.local"
	uid, err := s.users.ProvisionServiceUser(ctx, email, name)
	if err != nil {
		return "", apperr.Internal.WithCause(err)
	}
	if err := s.members.AddServiceMember(ctx, tenantID, uid, role); err != nil {
		return "", apperr.Internal.WithCause(err)
	}
	return uid, nil
}

// ResolvePrincipal implements authz.BearerResolver.
func (s *Service) ResolvePrincipal(ctx context.Context, token string) (reqctx.Identity, string, error) {
	p, err := s.store.principalByTokenHash(ctx, secret.Hash(token))
	if err != nil {
		return reqctx.Identity{}, "", err
	}
	if p.Kind == "apikey" {
		s.store.touchAPIKey(ctx, p.ID)
	}
	return reqctx.Identity{UserID: p.UserID, Kind: p.Kind, Scopes: p.Scopes}, p.TenantID, nil
}

// ── webhooks ──────────────────────────────────────────────────────────────

func (s *Service) CreateWebhook(ctx context.Context, url string, eventTypes []string) (Webhook, error) {
	if !strings.HasPrefix(url, "http://") && !strings.HasPrefix(url, "https://") {
		return Webhook{}, apperr.Validation.WithFields(map[string]any{"url": "must be http(s)"})
	}
	return s.store.createWebhook(ctx,
		Webhook{TenantID: reqctx.TenantID(ctx), URL: url, Secret: "whsec_" + secret.NewToken(), EventTypes: eventTypes},
		reqctx.UserID(ctx))
}

func (s *Service) ListWebhooks(ctx context.Context) ([]Webhook, error) {
	return s.store.listWebhooks(ctx, reqctx.TenantID(ctx))
}

func (s *Service) UpdateWebhook(ctx context.Context, id, url, status string, eventTypes []string) (Webhook, error) {
	if status != "active" && status != "paused" {
		status = "active"
	}
	return s.store.updateWebhook(ctx, reqctx.TenantID(ctx), id, url, status, eventTypes)
}

func (s *Service) DeleteWebhook(ctx context.Context, id string) error {
	return s.store.deleteWebhook(ctx, reqctx.TenantID(ctx), id)
}

func (s *Service) ListDeliveries(ctx context.Context, webhookID string, limit int) ([]Delivery, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	return s.store.listDeliveries(ctx, reqctx.TenantID(ctx), webhookID, limit)
}

func (s *Service) Redeliver(ctx context.Context, deliveryID string) error {
	return s.store.requeueDelivery(ctx, reqctx.TenantID(ctx), deliveryID)
}

// EventHandler is registered on the events.Bus by the module wiring.
func (s *Service) EventHandler() events.Handler { return s.disp.wireEvent }

// RunDispatcher blocks until ctx is cancelled, retrying due deliveries.
func (s *Service) RunDispatcher(ctx context.Context) { s.disp.Run(ctx) }
