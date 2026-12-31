package iam

import (
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/reqctx"
)

type handler struct {
	svc    *Service
	cookie CookieConfig
}

// CookieConfig controls the session cookie attributes.
type CookieConfig struct {
	Name   string
	Secure bool
}

func (h *handler) setSessionCookie(w http.ResponseWriter, c Credentials) {
	expires := c.Expires
	if c.BrowserOnly {
		expires = time.Time{} // no expiry: gone when the browser closes
	}
	http.SetCookie(w, &http.Cookie{
		Name:     h.cookie.Name,
		Value:    c.Token,
		Path:     "/",
		Expires:  expires,
		HttpOnly: true,
		Secure:   h.cookie.Secure,
		SameSite: http.SameSiteLaxMode,
	})
}

func (h *handler) clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name: h.cookie.Name, Value: "", Path: "/", MaxAge: -1,
		HttpOnly: true, Secure: h.cookie.Secure, SameSite: http.SameSiteLaxMode,
	})
}

// ── DTOs ───────────────────────────────────────────────────────────────────

type registerReq struct {
	Email    string `json:"email" validate:"required,email"`
	Password string `json:"password" validate:"required,min=8"`
	Name     string `json:"name" validate:"required,min=1,max=120"`
	Captcha  string `json:"captcha" validate:"omitempty,max=2048"`
}
type loginReq struct {
	Email    string `json:"email" validate:"required,email"`
	Password string `json:"password" validate:"required"`
	OTP      string `json:"otp" validate:"omitempty,max=32"`
	Captcha  string `json:"captcha" validate:"omitempty,max=2048"`
	Remember *bool  `json:"remember"` // false on a shared computer; missing means true
}
type oauthOTPReq struct {
	Ticket string `json:"ticket" validate:"required,max=128"`
	OTP    string `json:"otp" validate:"required,max=32"`
}
type mobileTokenReq struct {
	Email       string `json:"email" validate:"required,email"`
	Password    string `json:"password" validate:"required"`
	DeviceLabel string `json:"device_label" validate:"omitempty,max=120"`
	OTP         string `json:"otp" validate:"omitempty,max=32"`
}
type refreshTokenReq struct {
	RefreshToken string `json:"refresh_token" validate:"required"`
}
type tokenReq struct {
	Token string `json:"token" validate:"required"`
}
type forgotReq struct {
	Email   string `json:"email" validate:"required,email"`
	Captcha string `json:"captcha" validate:"omitempty,max=2048"`
}
type resetReq struct {
	Token    string `json:"token" validate:"required"`
	Password string `json:"password" validate:"required,min=8"`
}
type updateMeReq struct {
	Name   string  `json:"name" validate:"required,min=1,max=120"`
	Avatar *string `json:"avatar_url" validate:"omitempty,url"`
}

type userDTO struct {
	ID          string  `json:"id"`
	Email       string  `json:"email"`
	DisplayName string  `json:"display_name"`
	AvatarURL   *string `json:"avatar_url"`
	Verified    bool    `json:"email_verified"`
}

type mobileTokenDTO struct {
	AccessToken  string  `json:"access_token"`
	RefreshToken string  `json:"refresh_token"`
	TokenType    string  `json:"token_type"`
	ExpiresIn    int64   `json:"expires_in"`
	User         userDTO `json:"user"`
}

type mobileSessionDTO struct {
	ID               string     `json:"id"`
	DeviceLabel      string     `json:"device_label"`
	AccessExpiresAt  time.Time  `json:"access_expires_at"`
	RefreshExpiresAt time.Time  `json:"refresh_expires_at"`
	RevokedAt        *time.Time `json:"revoked_at"`
	CreatedAt        time.Time  `json:"created_at"`
}

func toUserDTO(u User) userDTO {
	return userDTO{
		ID: u.ID, Email: u.Email, DisplayName: u.DisplayName,
		AvatarURL: u.AvatarURL, Verified: u.EmailVerifiedAt != nil,
	}
}

// ── handlers ───────────────────────────────────────────────────────────────

func (h *handler) register(w http.ResponseWriter, r *http.Request) {
	var in registerReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	u, err := h.svc.Register(r.Context(), in.Email, in.Password, in.Name, in.Captcha, clientIP(r))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toUserDTO(u))
}

func (h *handler) login(w http.ResponseWriter, r *http.Request) {
	var in loginReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	u, cred, err := h.svc.Login(r.Context(), in.Email, in.Password, in.OTP, in.Captcha, in.Remember == nil || *in.Remember, r.UserAgent(), clientIP(r))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	h.setSessionCookie(w, cred)
	httpx.OK(w, toUserDTO(u))
}

func (h *handler) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(h.cookie.Name); err == nil {
		_ = h.svc.Logout(r.Context(), c.Value)
	}
	h.clearSessionCookie(w)
	httpx.NoContent(w)
}

func (h *handler) issueMobileToken(w http.ResponseWriter, r *http.Request) {
	var in mobileTokenReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	u, cred, err := h.svc.IssueMobileToken(r.Context(), in.Email, in.Password, in.OTP, strings.TrimSpace(in.DeviceLabel), r.UserAgent(), clientIP(r))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, mobileTokenDTO{AccessToken: cred.AccessToken, RefreshToken: cred.RefreshToken, TokenType: "Bearer", ExpiresIn: cred.ExpiresIn, User: toUserDTO(u)})
}

func (h *handler) refreshMobileToken(w http.ResponseWriter, r *http.Request) {
	var in refreshTokenReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	cred, err := h.svc.RefreshMobileToken(r.Context(), in.RefreshToken)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	u, err := h.svc.GetMe(r.Context(), cred.Session.UserID)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, mobileTokenDTO{AccessToken: cred.AccessToken, RefreshToken: cred.RefreshToken, TokenType: "Bearer", ExpiresIn: cred.ExpiresIn, User: toUserDTO(u)})
}

func (h *handler) revokeMobileToken(w http.ResponseWriter, r *http.Request) {
	raw := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	if raw == "" {
		httpx.Fail(w, r, apperr.Unauthorized)
		return
	}
	if err := h.svc.RevokeCurrentMobileToken(r.Context(), raw); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listMobileSessions(w http.ResponseWriter, r *http.Request) {
	rows, err := h.svc.ListMobileSessions(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]mobileSessionDTO, 0, len(rows))
	for _, m := range rows {
		out = append(out, mobileSessionDTO{ID: m.ID, DeviceLabel: m.DeviceLabel, AccessExpiresAt: m.AccessExpiresAt, RefreshExpiresAt: m.RefreshExpiresAt, RevokedAt: m.RevokedAt, CreatedAt: m.CreatedAt})
	}
	httpx.OK(w, out)
}

func (h *handler) revokeMobileSession(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.RevokeMobileSession(r.Context(), chi.URLParam(r, "sessionID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) verifyEmail(w http.ResponseWriter, r *http.Request) {
	var in tokenReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.VerifyEmail(r.Context(), in.Token); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) forgotPassword(w http.ResponseWriter, r *http.Request) {
	var in forgotReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.RequestPasswordReset(r.Context(), in.Email, in.Captcha, clientIP(r)); err != nil {
		httpx.Fail(w, r, err) // only the robot check fails here, never the email
		return
	}
	httpx.NoContent(w) // always 204 — no account enumeration
}

func (h *handler) resetPassword(w http.ResponseWriter, r *http.Request) {
	var in resetReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.ResetPassword(r.Context(), in.Token, in.Password); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) me(w http.ResponseWriter, r *http.Request) {
	u, err := h.svc.GetMe(r.Context(), reqctx.UserID(r.Context()))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toUserDTO(u))
}

func (h *handler) updateMe(w http.ResponseWriter, r *http.Request) {
	var in updateMeReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	u, err := h.svc.UpdateProfile(r.Context(), reqctx.UserID(r.Context()), in.Name, in.Avatar)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toUserDTO(u))
}

func (h *handler) providers(w http.ResponseWriter, _ *http.Request) {
	siteKey := ""
	if h.svc.captcha.enabled() {
		siteKey = h.svc.captcha.SiteKey
	}
	httpx.OK(w, map[string]any{
		"google":             h.svc.OAuthProviderEnabled("google"),
		"facebook":           h.svc.OAuthProviderEnabled("facebook"),
		"turnstile_site_key": siteKey,
		"demo":               h.svc.demo,
	})
}

func (h *handler) oauthStart(w http.ResponseWriter, r *http.Request) {
	if !h.svc.OAuthProviderEnabled(chi.URLParam(r, "provider")) {
		httpx.Fail(w, r, apperr.New(http.StatusNotImplemented, "NOT_IMPLEMENTED", "OAuth login is not configured"))
		return
	}
	dest, state, err := h.svc.oauth.AuthCodeURL(r.Context(), chi.URLParam(r, "provider"), r.URL.Query().Get("next"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	h.setOAuthStateCookie(w, state, int(oauthStateTTL.Seconds()))
	http.Redirect(w, r, dest, http.StatusFound)
}

func (h *handler) oauthCallback(w http.ResponseWriter, r *http.Request) {
	if !h.svc.OAuthProviderEnabled(chi.URLParam(r, "provider")) {
		httpx.Fail(w, r, apperr.New(http.StatusNotImplemented, "NOT_IMPLEMENTED", "OAuth login is not configured"))
		return
	}
	o, q := h.svc.oauth, r.URL.Query()
	fail := func(why string, err error) {
		if err != nil {
			slog.WarnContext(r.Context(), "oauth sign-in failed", "why", why, "err", err)
		}
		http.Redirect(w, r, o.webURL("/login?oauth_error="+why), http.StatusFound)
	}
	// The cookie ties the answer to the browser that asked, so nobody can be signed in to
	// another person's account by opening a prepared link.
	state := q.Get("state")
	c, err := r.Cookie(oauthStateCookie)
	h.setOAuthStateCookie(w, "", -1)
	if err != nil || state == "" || c.Value != state {
		fail("expired", nil)
		return
	}
	next, err := o.states.Take(r.Context(), state)
	if err != nil {
		fail("expired", nil)
		return
	}
	if q.Get("error") != "" || q.Get("code") == "" {
		fail("cancelled", nil)
		return
	}
	provider := chi.URLParam(r, "provider")
	info, err := o.Exchange(r.Context(), provider, q.Get("code"))
	if err != nil {
		fail("failed", err)
		return
	}
	res, err := h.svc.CompleteOAuth(r.Context(), provider, info, r.UserAgent(), clientIP(r))
	switch {
	case err != nil && apperr.As(err).Code == "FORBIDDEN":
		fail("blocked", err)
	case err != nil && apperr.As(err).Fields["email"] == "unverified":
		fail("unverified", err)
	case err != nil:
		fail("failed", err)
	case res.Ticket != "":
		v := url.Values{"otp_ticket": {res.Ticket}, "next": {next}}
		http.Redirect(w, r, o.webURL("/login?"+v.Encode()), http.StatusFound)
	default:
		h.setSessionCookie(w, res.Session)
		http.Redirect(w, r, o.webURL(next), http.StatusFound)
	}
}

const oauthStateCookie = "lac_oauth_state"

func (h *handler) setOAuthStateCookie(w http.ResponseWriter, v string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: oauthStateCookie, Value: v, Path: "/api/v1/auth/oauth", MaxAge: maxAge,
		HttpOnly: true, Secure: h.cookie.Secure, SameSite: http.SameSiteLaxMode,
	})
}

func (h *handler) oauthOTP(w http.ResponseWriter, r *http.Request) {
	var in oauthOTPReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	u, cred, err := h.svc.FinishOAuthOTP(r.Context(), in.Ticket, in.OTP, r.UserAgent(), clientIP(r))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	h.setSessionCookie(w, cred)
	httpx.OK(w, toUserDTO(u))
}

// routes mounts the public auth endpoints and the authenticated /me endpoints.
// requireAuth is supplied by the module wiring (authz middleware).
func (h *handler) routes(r chi.Router, requireAuth func(http.Handler) http.Handler) {
	r.Route("/auth", func(a chi.Router) {
		a.Post("/register", h.register)
		a.Post("/login", h.login)
		a.Post("/demo", h.enterDemo)
		a.Post("/logout", h.logout)
		a.Post("/verify-email", h.verifyEmail)
		a.Post("/password/forgot", h.forgotPassword)
		a.Post("/password/reset", h.resetPassword)
		a.Get("/providers", h.providers)
		a.Get("/oauth/{provider}", h.oauthStart)
		a.Get("/oauth/{provider}/callback", h.oauthCallback)
		a.Post("/oauth/otp", h.oauthOTP)
		a.Post("/token", h.issueMobileToken)
		a.Post("/refresh", h.refreshMobileToken)
	})
	r.Group(func(g chi.Router) {
		g.Use(requireAuth)
		g.Get("/me", h.me)
		g.Patch("/me", h.updateMe)
		g.Post("/auth/token/revoke", h.revokeMobileToken)
		g.Get("/auth/2fa", h.twoFAStatus)
		g.Post("/auth/2fa/setup", h.twoFASetup)
		g.Post("/auth/2fa/enable", h.twoFAEnable)
		g.Post("/auth/2fa/disable", h.twoFADisable)
		g.Get("/auth/sessions", h.listMobileSessions)
		g.Delete("/auth/sessions/{sessionID}", h.revokeMobileSession)
	})
}

// trustProxy: only honour X-Forwarded-For when a reverse proxy we control sets it.
// Otherwise any client could pick its own rate-limit bucket by sending the header.
var trustProxy = os.Getenv("TRUST_PROXY") == "true"

func clientIP(r *http.Request) string {
	if trustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			parts := strings.Split(xff, ",") // the last entry is the one our proxy appended
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}
