package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDemoLock(t *testing.T) {
	h := lockDemo(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) }))
	for _, c := range []struct {
		method, path string
		locked       bool
	}{
		{"POST", "/api/v1/auth/2fa/enable", true},
		{"POST", "/api/v1/auth/password/reset", true},
		{"PATCH", "/api/v1/me", true},
		{"PATCH", "/api/v1/workspaces/demo-lac", true},
		{"PUT", "/api/v1/workspaces/demo-lac/members/u1/hr", true},
		{"POST", "/api/v1/workspaces/demo-lac/invitations", true},
		{"POST", "/api/v1/admin/members/u1/suspend", true},
		{"PATCH", "/api/v1/admin/settings/products", true},
		{"POST", "/api/v1/integrations/api-keys", true},
		{"GET", "/api/v1/admin/settings/products", false},
		{"POST", "/api/v1/auth/login", false},
		{"POST", "/api/v1/auth/logout", false},
		{"POST", "/api/v1/workspaces/demo-lac/departments", false},
		{"POST", "/api/v1/crm/customers", false},
		{"POST", "/api/v1/meetings/m1/token", false},
	} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(c.method, c.path, nil))
		if got := w.Code == http.StatusForbidden; got != c.locked {
			t.Errorf("%s %s: locked %v, want %v", c.method, c.path, got, c.locked)
		}
	}
}
