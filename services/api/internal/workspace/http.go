package workspace

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/httpx"
)

type handler struct {
	svc     *Service
	can     *authz.Checker
	mw      *authz.Middleware
	require func(http.Handler) http.Handler
}

// ── DTOs ───────────────────────────────────────────────────────────────────

type createTenantReq struct {
	Name string `json:"name" validate:"required,min=1,max=120"`
	Slug string `json:"slug" validate:"required,min=3,max=40"`
	// Products switches apps on or off from the start; missing ones stay on.
	Products map[string]bool `json:"products" validate:"max=50"`
}
type updateTenantReq struct {
	Name    string  `json:"name" validate:"required,min=1,max=120"`
	LogoURL *string `json:"logo_url" validate:"omitempty,url"`
}
type inviteReq struct {
	Email string `json:"email" validate:"required,email"`
	Role  string `json:"role" validate:"required,oneof=ADMIN MEMBER GUEST"`
}
type roleReq struct {
	Role string `json:"role" validate:"required,oneof=OWNER ADMIN MEMBER GUEST"`
}
type createDeptReq struct {
	ParentID *string `json:"parent_id" validate:"omitempty"`
	Name     string  `json:"name" validate:"required,min=1,max=120"`
}
type updateDeptReq struct {
	Name     string  `json:"name" validate:"required,min=1,max=120"`
	Reparent bool    `json:"reparent"`
	ParentID *string `json:"parent_id" validate:"omitempty"`
}
type assignDeptReq struct {
	UserID string `json:"user_id" validate:"required"`
}

type tenantDTO struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Slug    string   `json:"slug"`
	LogoURL *string  `json:"logo_url"`
	Status  string   `json:"status"`
	MyRole  string   `json:"my_role,omitempty"`
	IsHR    bool     `json:"is_hr"`
	Leads   []string `json:"leads"`
}

func toTenantDTO(t Tenant) tenantDTO {
	return tenantDTO{ID: t.ID, Name: t.Name, Slug: t.Slug, LogoURL: t.LogoURL, Status: t.Status, MyRole: t.MyRole, IsHR: t.IsHR, Leads: t.Leads}
}

type memberDTO struct {
	UserID      string     `json:"user_id"`
	Email       string     `json:"email"`
	DisplayName string     `json:"display_name"`
	Role        string     `json:"role"`
	Status      string     `json:"status"`
	JoinedAt    *time.Time `json:"joined_at"`
	IsHR        bool       `json:"is_hr"`
}

type deptDTO struct {
	ID       string  `json:"id"`
	ParentID *string `json:"parent_id"`
	Name     string  `json:"name"`
	Path     string  `json:"path"`
}

// ── handlers ───────────────────────────────────────────────────────────────

func (h *handler) listMine(w http.ResponseWriter, r *http.Request) {
	ts, err := h.svc.ListMyTenants(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]tenantDTO, 0, len(ts))
	for _, t := range ts {
		out = append(out, toTenantDTO(t))
	}
	httpx.OK(w, out)
}

func (h *handler) create(w http.ResponseWriter, r *http.Request) {
	var in createTenantReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	t, err := h.svc.CreateTenant(r.Context(), in.Name, in.Slug, in.Products)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toTenantDTO(t))
}

func (h *handler) get(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.WorkspaceRead, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	t, err := h.svc.GetTenant(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toTenantDTO(t))
}

func (h *handler) update(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.WorkspaceUpdate, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in updateTenantReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	t, err := h.svc.UpdateTenant(r.Context(), in.Name, in.LogoURL)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toTenantDTO(t))
}

func (h *handler) listMembers(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.WorkspaceRead, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	ms, err := h.svc.ListMembers(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]memberDTO, 0, len(ms))
	for _, m := range ms {
		out = append(out, memberDTO(m))
	}
	httpx.OK(w, out)
}

func (h *handler) invite(w http.ResponseWriter, r *http.Request) {
	var in inviteReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.can.Can(r.Context(), authz.MemberInvite, authz.TenantScoped()); err != nil {
		if !h.svc.MemberMayInvite(r.Context(), in.Role) {
			httpx.Fail(w, r, err)
			return
		}
	}
	inv, err := h.svc.InviteMember(r.Context(), in.Email, in.Role)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, map[string]any{"id": inv.ID, "email": inv.Email, "role": inv.Role, "expires_at": inv.ExpiresAt})
}

func (h *handler) acceptInvitation(w http.ResponseWriter, r *http.Request) {
	tenantID, err := h.svc.AcceptInvitation(r.Context(), chi.URLParam(r, "token"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{"workspace_id": tenantID})
}

func (h *handler) updateRole(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.MemberManage, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in roleReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.UpdateMemberRole(r.Context(), chi.URLParam(r, "userID"), in.Role); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) removeMember(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.MemberManage, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.RemoveMember(r.Context(), chi.URLParam(r, "userID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listDepartments(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.WorkspaceRead, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	ds, err := h.svc.ListDepartments(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]deptDTO, 0, len(ds))
	for _, d := range ds {
		out = append(out, deptDTO{ID: d.ID, ParentID: d.ParentID, Name: d.Name, Path: d.Path})
	}
	httpx.OK(w, out)
}

func (h *handler) createDepartment(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.DepartmentManage, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in createDeptReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	d, err := h.svc.CreateDepartment(r.Context(), in.ParentID, in.Name)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, deptDTO{ID: d.ID, ParentID: d.ParentID, Name: d.Name, Path: d.Path})
}

func (h *handler) updateDepartment(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.DepartmentManage, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in updateDeptReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var parent *string
	if in.Reparent {
		root := ""
		if in.ParentID != nil {
			root = *in.ParentID
		}
		parent = &root
	}
	d, err := h.svc.UpdateDepartment(r.Context(), chi.URLParam(r, "deptID"), in.Name, parent)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, deptDTO{ID: d.ID, ParentID: d.ParentID, Name: d.Name, Path: d.Path})
}

func (h *handler) assignDepartment(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.DepartmentManage, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in assignDeptReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.AssignUserToDepartment(r.Context(), chi.URLParam(r, "deptID"), in.UserID); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) deleteDepartment(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.DepartmentManage, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.DeleteDepartment(r.Context(), chi.URLParam(r, "deptID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listDepartmentMembers(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.WorkspaceRead, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	ds, err := h.svc.ListDepartmentMembers(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]map[string]string, 0, len(ds))
	for _, d := range ds {
		out = append(out, map[string]string{"department_id": d.DepartmentID, "user_id": d.UserID, "role": d.Role})
	}
	httpx.OK(w, out)
}

func (h *handler) removeDepartmentMember(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.DepartmentManage, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.RemoveUserFromDepartment(r.Context(), chi.URLParam(r, "deptID"), chi.URLParam(r, "userID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) setDepartmentRole(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.DepartmentManage, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in struct {
		Role string `json:"role" validate:"required"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.SetDepartmentRole(r.Context(), chi.URLParam(r, "deptID"), chi.URLParam(r, "userID"), in.Role); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) setHR(w http.ResponseWriter, r *http.Request) {
	if err := h.can.Can(r.Context(), authz.MemberManage, authz.TenantScoped()); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var in struct {
		IsHR bool `json:"is_hr"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.SetHR(r.Context(), chi.URLParam(r, "userID"), in.IsHR); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) routes(r chi.Router) {
	r.Route("/workspaces", func(wr chi.Router) {
		wr.Use(h.require)
		wr.Get("/", h.listMine)
		wr.Post("/", h.create)

		wr.Route("/{workspaceID}", func(tr chi.Router) {
			tr.Use(h.mw.RequireTenant)
			tr.Get("/", h.get)
			tr.Patch("/", h.update)
			tr.Get("/members", h.listMembers)
			tr.Post("/invitations", h.invite)
			tr.Patch("/members/{userID}", h.updateRole)
			tr.Delete("/members/{userID}", h.removeMember)
			tr.Get("/departments", h.listDepartments)
			tr.Post("/departments", h.createDepartment)
			tr.Patch("/departments/{deptID}", h.updateDepartment)
			tr.Delete("/departments/{deptID}", h.deleteDepartment)
			tr.Get("/department-members", h.listDepartmentMembers)
			tr.Post("/departments/{deptID}/members", h.assignDepartment)
			tr.Delete("/departments/{deptID}/members/{userID}", h.removeDepartmentMember)
			tr.Put("/departments/{deptID}/members/{userID}/role", h.setDepartmentRole)
			tr.Put("/members/{userID}/hr", h.setHR)
		})
	})

	r.With(h.require).Post("/invitations/{token}/accept", h.acceptInvitation)
}
