package authz

import (
	"context"
	"errors"
	"testing"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

func TestRoleAllows(t *testing.T) {
	cases := []struct {
		role   string
		action Action
		want   bool
	}{
		{"OWNER", WorkspaceDelete, true}, // owner has "*"
		{"OWNER", MemberManage, true},
		{"ADMIN", MemberManage, true},
		{"ADMIN", WorkspaceDelete, false}, // not in admin set
		{"MEMBER", WorkspaceRead, true},
		{"MEMBER", MemberInvite, false},
		{"GUEST", WorkspaceUpdate, false},
		{"NOBODY", WorkspaceRead, false}, // unknown role
	}
	for _, c := range cases {
		if got := roleAllows(c.role, c.action); got != c.want {
			t.Errorf("roleAllows(%q,%q)=%v want %v", c.role, c.action, got, c.want)
		}
	}
}

func TestCanRequiresTenant(t *testing.T) {
	c := &Checker{} // no DB needed: bails before any query
	err := c.Can(context.Background(), WorkspaceRead, TenantScoped())
	if !errors.Is(err, apperr.Unauthorized) {
		t.Fatalf("want Unauthorized, got %v", err)
	}
}

func TestCanFallsBackToRoleMatrix(t *testing.T) {
	c := &Checker{}
	ctx := reqctx.WithTenant(context.Background(), reqctx.Tenant{ID: "t1", Role: "ADMIN"})

	if err := c.Can(ctx, MemberInvite, TenantScoped()); err != nil {
		t.Fatalf("admin should invite: %v", err)
	}
	if err := c.Can(ctx, WorkspaceDelete, TenantScoped()); !errors.Is(err, apperr.Forbidden) {
		t.Fatalf("admin should not delete workspace, got %v", err)
	}
}
