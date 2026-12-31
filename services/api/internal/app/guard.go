package app

import (
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/ratelimit"
	"github.com/lark-platform/api/shared/secret"
)

// signInRequestsPerMinute is far above what a person causes by clicking around, and low enough
// that a script cannot copy a workspace in one go.
const signInRequestsPerMinute = 600

// limitSignIn caps API calls per sign-in (session cookie or bearer token), not per address, because
// a whole office can share one address. Callers without either reach only the sign-in endpoints,
// which have their own tighter limits.
func limitSignIn(l *ratelimit.Limiter, cookieName string, limit int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			key := r.Header.Get("Authorization")
			if c, err := r.Cookie(cookieName); err == nil && key == "" {
				key = c.Value
			}
			if key != "" {
				if err := l.Allow(r.Context(), "api:"+secret.Hash(key), limit, time.Minute); err != nil {
					w.Header().Set("Retry-After", "60")
					httpx.Fail(w, r, err)
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

// demoLocked is what nobody may change on the public demo. Its passwords are printed in the README,
// so one visitor could otherwise lock out or remove everybody else, or send mail to strangers.
var demoLocked = regexp.MustCompile(`^/api/v1/(` + strings.Join([]string{
	`me`,
	`auth/2fa/.+`,
	`auth/sessions/.+`,
	`auth/password/.+`,
	`admin/(settings|members|sessions|invitations)/.+`,
	`workspaces/[^/]+`,
	`workspaces/[^/]+/(invitations|members)(/.+)?`,
	`integrations/.+`,
}, "|") + `)/?$`)

var errDemoLocked = apperr.New(http.StatusForbidden, "DEMO_LOCKED",
	"Đây là bản demo dùng chung nên mục này chỉ để xem. Các chức năng khác bạn cứ dùng thử thoải mái.")

func lockDemo(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions && demoLocked.MatchString(r.URL.Path) {
			httpx.Fail(w, r, errDemoLocked)
			return
		}
		next.ServeHTTP(w, r)
	})
}
