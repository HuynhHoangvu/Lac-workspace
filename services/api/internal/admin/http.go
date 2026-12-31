package admin

import (
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
)

type handler struct {
	svc *Service
	can *authz.Checker
}

// ── DTOs ───────────────────────────────────────────────────────────────────

type settingsDTO struct {
	Company   Company         `json:"company"`
	Products  map[string]bool `json:"products"`
	Security  Security        `json:"security"`
	UpdatedAt *time.Time      `json:"updated_at"`
}

func toSettingsDTO(s Settings) settingsDTO {
	return settingsDTO{Company: s.Company, Products: s.productsView(), Security: s.Security, UpdatedAt: s.UpdatedAt}
}

type productsReq struct {
	Products map[string]bool `json:"products" validate:"required"`
}

// ── helpers ────────────────────────────────────────────────────────────────

// guard wraps a handler with a tenant-scoped authz check.
func (h *handler) guard(action authz.Action, fn http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := h.can.Can(r.Context(), action, authz.TenantScoped()); err != nil {
			httpx.Fail(w, r, err)
			return
		}
		fn(w, r)
	}
}

func parseTime(v string) (*time.Time, error) {
	if v == "" {
		return nil, nil
	}
	if t, err := time.Parse(time.RFC3339, v); err == nil {
		return &t, nil
	}
	t, err := time.Parse("2006-01-02", v)
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// ── handlers ───────────────────────────────────────────────────────────────

func (h *handler) overview(w http.ResponseWriter, r *http.Request) {
	o, recent, err := h.svc.Overview(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{"stats": o, "recent_audit": recent})
}

func (h *handler) analytics(w http.ResponseWriter, r *http.Request) {
	days := 7
	switch r.URL.Query().Get("range") {
	case "", "7d":
	case "30d":
		days = 30
	case "90d":
		days = 90
	default:
		httpx.Fail(w, r, apperr.BadRequest.WithFields(map[string]any{"range": "7d|30d|90d"}))
		return
	}
	pts, err := h.svc.Analytics(r.Context(), days)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, pts)
}

// features is readable by every member: the web shell uses it to hide
// disabled products from navigation.
func (h *handler) features(w http.ResponseWriter, r *http.Request) {
	st, err := h.svc.Settings(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{"products": st.productsView(), "members_can_create_channels": st.Security.MembersCreateChannels})
}

func (h *handler) getSettings(w http.ResponseWriter, r *http.Request) {
	st, err := h.svc.Settings(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toSettingsDTO(st))
}

func (h *handler) updateCompany(w http.ResponseWriter, r *http.Request) {
	var in Company
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	st, err := h.svc.UpdateCompany(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toSettingsDTO(st))
}

func (h *handler) updateProducts(w http.ResponseWriter, r *http.Request) {
	var in productsReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	st, err := h.svc.UpdateProducts(r.Context(), in.Products)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toSettingsDTO(st))
}

func (h *handler) updateSecurity(w http.ResponseWriter, r *http.Request) {
	var in Security
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	st, err := h.svc.UpdateSecurity(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toSettingsDTO(st))
}

func (h *handler) listInvitations(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.ListInvitations(r.Context(), r.URL.Query().Get("status"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, out)
}

func (h *handler) revokeInvitation(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.RevokeInvitation(r.Context(), chi.URLParam(r, "id")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) resendInvitation(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.ResendInvitation(r.Context(), chi.URLParam(r, "id")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) suspend(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.SuspendMember(r.Context(), chi.URLParam(r, "userID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) reactivate(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.ReactivateMember(r.Context(), chi.URLParam(r, "userID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) signOut(w http.ResponseWriter, r *http.Request) {
	n, err := h.svc.SignOutMember(r.Context(), chi.URLParam(r, "userID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{"revoked": n})
}

func (h *handler) listSessions(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.ListSessions(r.Context(), r.URL.Query().Get("user"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, out)
}

func (h *handler) revokeSession(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.RevokeSession(r.Context(), chi.URLParam(r, "id")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) auditLogs(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	from, err1 := parseTime(q.Get("from"))
	to, err2 := parseTime(q.Get("to"))
	if err1 != nil || err2 != nil {
		httpx.Fail(w, r, apperr.BadRequest.WithFields(map[string]any{"from/to": "RFC3339 or YYYY-MM-DD"}))
		return
	}
	limit, _ := strconv.Atoi(q.Get("limit"))
	out, next, err := h.svc.AuditLogs(r.Context(), AuditFilter{
		Action: q.Get("action"), ActorID: q.Get("actor"), ResourceType: q.Get("resource_type"),
		From: from, To: to, Cursor: q.Get("cursor"), Limit: limit,
	})
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Page(w, out, map[string]any{"next_cursor": next})
}

func (h *handler) routes(r chi.Router) {
	r.Get("/features", h.guard(authz.WorkspaceRead, h.features))

	r.Get("/overview", h.guard(authz.AuditRead, h.overview))
	r.Get("/analytics", h.guard(authz.AuditRead, h.analytics))
	r.Get("/audit-logs", h.guard(authz.AuditRead, h.auditLogs))

	r.Get("/settings", h.guard(authz.AuditRead, h.getSettings))
	r.Patch("/settings/company", h.guard(authz.WorkspaceUpdate, h.updateCompany))
	r.Patch("/settings/products", h.guard(authz.WorkspaceUpdate, h.updateProducts))
	r.Patch("/settings/security", h.guard(authz.WorkspaceUpdate, h.updateSecurity))

	r.Get("/invitations", h.guard(authz.MemberInvite, h.listInvitations))
	r.Delete("/invitations/{id}", h.guard(authz.MemberInvite, h.revokeInvitation))
	r.Post("/invitations/{id}/resend", h.guard(authz.MemberInvite, h.resendInvitation))

	r.Post("/members/{userID}/suspend", h.guard(authz.MemberManage, h.suspend))
	r.Post("/members/{userID}/reactivate", h.guard(authz.MemberManage, h.reactivate))
	r.Post("/members/{userID}/sign-out", h.guard(authz.MemberManage, h.signOut))

	r.Get("/sessions", h.guard(authz.MemberManage, h.listSessions))
	r.Delete("/sessions/{id}", h.guard(authz.MemberManage, h.revokeSession))
}
