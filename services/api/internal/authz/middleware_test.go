package authz

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

type stubAuth struct{ session, member error }

func (s stubAuth) ResolveSession(context.Context, string) (reqctx.Identity, error) {
	return reqctx.Identity{UserID: "u1"}, s.session
}

func (s stubAuth) MemberRole(context.Context, string, string) (string, error) {
	return "MEMBER", s.member
}

// A restarting database must not look like "your session is over": the web signs people out on 401.
func TestDatabaseOutageIsNotSignOut(t *testing.T) {
	down := errors.New("connection refused")
	for name, c := range map[string]struct {
		stub stubAuth
		want int
	}{
		"signed in":          {stubAuth{}, http.StatusOK},
		"session gone":       {stubAuth{session: apperr.Unauthorized}, http.StatusUnauthorized},
		"db down on session": {stubAuth{session: down}, http.StatusServiceUnavailable},
		"not a member":       {stubAuth{member: apperr.NotFound}, http.StatusNotFound},
		"db down on member":  {stubAuth{member: down}, http.StatusServiceUnavailable},
	} {
		m := &Middleware{CookieName: "sid", Sessions: c.stub, Members: c.stub}
		h := m.RequireAuth(m.RequireTenant(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {})))
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.AddCookie(&http.Cookie{Name: "sid", Value: "x"})
		r.Header.Set("X-Workspace-Id", "t1")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != c.want {
			t.Errorf("%s: %d, want %d", name, w.Code, c.want)
		}
	}
}
