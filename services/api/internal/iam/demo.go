package iam

import (
	"context"
	"net/http"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
)

// demoAccounts are the only accounts a visitor of the public demo can enter without a password.
// Visitors share them, so the per-email sign-in limit does not apply here; the per-address one does.
var demoAccounts = map[string]string{
	"seller": "an.nguyen@alpha-corp.vn",
	"lead":   "nam.pham@alpha-corp.vn",
	"hr":     "lan.hoang@alpha-corp.vn",
	"owner":  "owner@lac-demo.vn",
}

type demoReq struct {
	Role string `json:"role" validate:"required,oneof=seller lead hr owner"`
}

// EnterDemo signs a visitor in as one of the sample people. Closed unless the server runs the demo.
func (s *Service) EnterDemo(ctx context.Context, role, ua, ip string) (User, Credentials, error) {
	email, ok := demoAccounts[role]
	if !s.demo || !ok {
		return User{}, Credentials{}, apperr.NotFound
	}
	if err := s.limiter.Allow(ctx, "demo:"+ip, 20, time.Minute); err != nil {
		return User{}, Credentials{}, err
	}
	u, err := s.store.userByEmail(ctx, email)
	if err != nil {
		return User{}, Credentials{}, err
	}
	if u.Status != "active" {
		return User{}, Credentials{}, apperr.Forbidden
	}
	cred, err := s.openSession(ctx, u.ID, "demo", false, ua, ip)
	return u, cred, err
}

func (h *handler) enterDemo(w http.ResponseWriter, r *http.Request) {
	var in demoReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	u, cred, err := h.svc.EnterDemo(r.Context(), in.Role, r.UserAgent(), clientIP(r))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	h.setSessionCookie(w, cred)
	httpx.OK(w, toUserDTO(u))
}
