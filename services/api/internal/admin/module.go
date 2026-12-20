// Package admin is the Admin Console backend (docs/ADMIN_CONSOLE.md): tenant
// settings (company, product toggles, security policy), invitation and member
// lifecycle, session management, audit-log reads, overview and analytics.
//
// Service.Gate enforces the settings on every other module's tenant routes,
// and Service implements workspace.InvitePolicy.
package admin

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/audit"
	"github.com/lark-platform/api/shared/mail"
)

type Deps struct {
	DB         *pgxpool.Pool
	Audit      *audit.Recorder
	Mail       mail.Sender
	WebBaseURL string
}

func New(d Deps) *Service {
	return &Service{
		store: &store{db: d.DB},
		audit: d.Audit,
		mail:  d.Mail,
		web:   d.WebBaseURL,
		cache: &settingsCache{m: map[string]cacheEntry{}},
	}
}

type module struct {
	h       *handler
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

// NewModule mounts /admin. requireTenant should already include Gate("") so
// the guest and session policies apply to the console too.
func NewModule(svc *Service, checker *authz.Checker, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{h: &handler{svc: svc, can: checker}, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "admin" }

func (m *module) Routes(r chi.Router) {
	r.Route("/admin", func(g chi.Router) {
		g.Use(m.require, m.tenant)
		m.h.routes(g)
	})
}

// AuditRoutes records an audit entry for each successful (2xx) request whose
// method + chi route pattern appears in actions. It lets modules that predate
// the admin console (platform, automation) be audited without touching them.
// Patterns are relative to /api/v1, e.g. "DELETE /integrations/api-keys/{id}".
func AuditRoutes(rec *audit.Recorder, resourceType string, actions map[string]string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
				next.ServeHTTP(w, r)
				return
			}
			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(ww, r)
			status := ww.Status()
			if status < 200 || status >= 300 {
				return
			}
			rctx := chi.RouteContext(r.Context())
			if rctx == nil {
				return
			}
			pattern := trimAPIPrefix(rctx.RoutePattern())
			action, ok := actions[r.Method+" "+pattern]
			if !ok {
				return
			}
			rec.Record(r.Context(), action, resourceType, rctx.URLParam("id"), map[string]any{"path": r.URL.Path})
		})
	}
}

func trimAPIPrefix(p string) string {
	const prefix = "/api/v1"
	if len(p) >= len(prefix) && p[:len(prefix)] == prefix {
		p = p[len(prefix):]
	}
	if len(p) > 1 && p[len(p)-1] == '/' {
		p = p[:len(p)-1]
	}
	return p
}

// PlatformAuditActions and AutomationAuditActions name the audited mutations of
// the platform and automation modules.
var PlatformAuditActions = map[string]string{
	"POST /integrations/api-keys":                                        "api_key.created",
	"DELETE /integrations/api-keys/{id}":                                 "api_key.revoked",
	"POST /integrations/bots":                                            "bot.created",
	"DELETE /integrations/bots/{id}":                                     "bot.revoked",
	"POST /integrations/webhooks":                                        "webhook.created",
	"PATCH /integrations/webhooks/{id}":                                  "webhook.updated",
	"DELETE /integrations/webhooks/{id}":                                 "webhook.deleted",
	"POST /integrations/webhooks/{id}/deliveries/{deliveryID}/redeliver": "webhook.redelivered",
}

// Archives, logistics and billing are audited because they hold records, financial decisions
// and money: every successful mutation leaves an entry.
var ArchivesAuditActions = map[string]string{
	"POST /archives":           "archive.created",
	"POST /archives/{id}/sign": "archive.signed",
	"DELETE /archives/{id}":    "archive.deleted",
}

var LogisticsAuditActions = map[string]string{
	"POST /logistics/shipments":              "shipment.created",
	"POST /logistics/shipments/{id}/events":  "shipment.event_added",
	"POST /logistics/vehicles":               "vehicle.created",
	"PATCH /logistics/vehicles/{id}":         "vehicle.updated",
	"POST /logistics/hubs":                   "hub.created",
	"PATCH /logistics/hubs/{id}":             "hub.updated",
	"POST /logistics/incidents":              "incident.reported",
	"POST /logistics/incidents/{id}/approve": "incident.approved",
	"POST /logistics/incidents/{id}/resolve": "incident.resolved",
}

var BillingAuditActions = map[string]string{
	"POST /billing/orders":             "billing.order_created",
	"POST /billing/orders/{id}/cancel": "billing.order_cancelled",
}

var AutomationAuditActions = map[string]string{
	"POST /automations":           "automation.created",
	"PATCH /automations/{id}":     "automation.updated",
	"DELETE /automations/{id}":    "automation.deleted",
	"PUT /automations/{id}/steps": "automation.steps_updated",
}
