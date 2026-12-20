package iam

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/kv"
	"github.com/lark-platform/api/shared/secret"
)

const (
	facebookAuthURL  = "https://www.facebook.com/v20.0/dialog/oauth"
	facebookTokenURL = "https://graph.facebook.com/v20.0/oauth/access_token"
	facebookUserURL  = "https://graph.facebook.com/me"
	oauthStateTTL    = 10 * time.Minute
	oauthTicketTTL   = 5 * time.Minute
)

// Variables so that tests can point them at a local server.
var (
	GoogleAuthURL     = "https://accounts.google.com/o/oauth2/v2/auth"
	GoogleTokenURL    = "https://oauth2.googleapis.com/token"
	GoogleUserInfoURL = "https://www.googleapis.com/oauth2/v2/userinfo"
)

// OAuth holds configuration for supported external identity providers.
type OAuth struct {
	googleID       string
	googleSecret   string
	facebookID     string
	facebookSecret string
	apiBaseURL     string // for building the redirect_uri
	webBaseURL     string // where to send the browser after login
	states         *kv.Store
	http           *http.Client
}

func NewOAuth(googleID, googleSecret, facebookID, facebookSecret, apiBaseURL, webBaseURL string, states *kv.Store) *OAuth {
	if (googleID == "" || googleSecret == "") && (facebookID == "" || facebookSecret == "") {
		return nil
	}
	return &OAuth{
		googleID: googleID, googleSecret: googleSecret,
		facebookID: facebookID, facebookSecret: facebookSecret,
		apiBaseURL: strings.TrimSuffix(apiBaseURL, "/"),
		webBaseURL: strings.TrimSuffix(webBaseURL, "/"),
		states:     states,
		http:       &http.Client{Timeout: 10 * time.Second},
	}
}

func (o *OAuth) ProviderEnabled(provider string) bool {
	switch provider {
	case "google":
		return o.googleID != "" && o.googleSecret != ""
	case "facebook":
		return o.facebookID != "" && o.facebookSecret != ""
	default:
		return false
	}
}

func (o *OAuth) redirectURI(provider string) string {
	return o.apiBaseURL + "/api/v1/auth/oauth/" + provider + "/callback"
}

// AuthCodeURL stores a fresh state nonce with the page to return to, and returns the provider
// consent URL. The caller must also put state in a cookie of this browser.
func (o *OAuth) AuthCodeURL(ctx context.Context, provider, next string) (dest, state string, err error) {
	if !o.ProviderEnabled(provider) {
		return "", "", apperr.NotFound
	}
	state = secret.NewToken()
	if err := o.states.Put(ctx, state, safePath(next), oauthStateTTL); err != nil {
		return "", "", apperr.Internal.WithCause(err)
	}
	clientID := o.googleID
	scope := "openid email profile"
	authURL := GoogleAuthURL
	if provider == "facebook" {
		clientID, scope, authURL = o.facebookID, "email,public_profile", facebookAuthURL
	}
	q := url.Values{
		"client_id":     {clientID},
		"redirect_uri":  {o.redirectURI(provider)},
		"response_type": {"code"},
		"scope":         {scope},
		"state":         {state},
		"access_type":   {"online"},
		"prompt":        {"select_account"},
	}
	if provider == "google" {
		q.Set("access_type", "online")
		q.Set("prompt", "select_account")
	} else {
		q.Del("access_type")
		q.Del("prompt")
	}
	return authURL + "?" + q.Encode(), state, nil
}

type OAuthProfile struct {
	Sub           string `json:"id"`
	Email         string `json:"email"`
	VerifiedEmail bool   `json:"verified_email"`
	Name          string `json:"name"`
}

// Exchange swaps the code for a token and returns the profile. Check the state first.
func (o *OAuth) Exchange(ctx context.Context, provider, code string) (OAuthProfile, error) {
	if provider == "facebook" {
		return o.exchangeFacebook(ctx, code)
	}

	form := url.Values{
		"code":          {code},
		"client_id":     {o.googleID},
		"client_secret": {o.googleSecret},
		"redirect_uri":  {o.redirectURI(provider)},
		"grant_type":    {"authorization_code"},
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, GoogleTokenURL, strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := o.http.Do(req)
	if err != nil {
		return OAuthProfile{}, apperr.Internal.WithCause(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return OAuthProfile{}, apperr.BadRequest.WithFields(map[string]any{"code": "exchange_failed"})
	}
	var tok struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&tok); err != nil || tok.AccessToken == "" {
		return OAuthProfile{}, apperr.Internal.WithCause(errors.New("no access_token in response"))
	}

	uReq, _ := http.NewRequestWithContext(ctx, http.MethodGet, GoogleUserInfoURL, nil)
	uReq.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	uResp, err := o.http.Do(uReq)
	if err != nil {
		return OAuthProfile{}, apperr.Internal.WithCause(err)
	}
	defer func() { _ = uResp.Body.Close() }()
	if uResp.StatusCode != http.StatusOK {
		return OAuthProfile{}, apperr.Internal.WithCause(fmt.Errorf("userinfo status %d", uResp.StatusCode))
	}
	var info OAuthProfile
	if err := json.NewDecoder(uResp.Body).Decode(&info); err != nil {
		return OAuthProfile{}, apperr.Internal.WithCause(err)
	}
	if info.Email == "" || info.Sub == "" {
		return OAuthProfile{}, apperr.BadRequest.WithFields(map[string]any{"profile": "incomplete"})
	}
	return info, nil
}

func (o *OAuth) exchangeFacebook(ctx context.Context, code string) (OAuthProfile, error) {
	q := url.Values{
		"client_id": {o.facebookID}, "client_secret": {o.facebookSecret},
		"redirect_uri": {o.redirectURI("facebook")}, "code": {code},
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, facebookTokenURL+"?"+q.Encode(), nil)
	resp, err := o.http.Do(req)
	if err != nil {
		return OAuthProfile{}, apperr.Internal.WithCause(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return OAuthProfile{}, apperr.BadRequest.WithFields(map[string]any{"code": "exchange_failed"})
	}
	var tok struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&tok); err != nil || tok.AccessToken == "" {
		return OAuthProfile{}, apperr.Internal.WithCause(errors.New("no access_token in response"))
	}
	uq := url.Values{"fields": {"id,name,email"}, "access_token": {tok.AccessToken}}
	uReq, _ := http.NewRequestWithContext(ctx, http.MethodGet, facebookUserURL+"?"+uq.Encode(), nil)
	uResp, err := o.http.Do(uReq)
	if err != nil {
		return OAuthProfile{}, apperr.Internal.WithCause(err)
	}
	defer func() { _ = uResp.Body.Close() }()
	if uResp.StatusCode != http.StatusOK {
		return OAuthProfile{}, apperr.Internal.WithCause(fmt.Errorf("userinfo status %d", uResp.StatusCode))
	}
	var info OAuthProfile
	if err := json.NewDecoder(uResp.Body).Decode(&info); err != nil {
		return OAuthProfile{}, apperr.Internal.WithCause(err)
	}
	if info.Email == "" || info.Sub == "" {
		return OAuthProfile{}, apperr.BadRequest.WithFields(map[string]any{"profile": "email_required"})
	}
	return info, nil
}

// webURL builds a link into the web app. path must come from safePath or be a constant.
func (o *OAuth) webURL(path string) string { return o.webBaseURL + path }

// safePath keeps only paths inside this app, so "next" cannot send people to another site.
func safePath(p string) string {
	if !strings.HasPrefix(p, "/") || strings.HasPrefix(p, "//") || strings.ContainsAny(p, "\\\r\n\t") {
		return "/"
	}
	return p
}

// OAuthResult has either a session, or a ticket when the account still needs its second factor.
type OAuthResult struct {
	Session Credentials
	Ticket  string
}

// CompleteOAuth finds or creates the local account for an external profile.
func (s *Service) CompleteOAuth(ctx context.Context, provider string, info OAuthProfile, ua, ip string) (OAuthResult, error) {
	uid, err := s.store.userIDByOAuth(ctx, provider, info.Sub)
	if err != nil {
		if !errors.Is(err, apperr.NotFound) {
			return OAuthResult{}, apperr.Internal.WithCause(err)
		}
		if uid, err = s.linkOrCreate(ctx, provider, info); err != nil {
			return OAuthResult{}, err
		}
	}
	u, err := s.store.userByID(ctx, uid)
	if err != nil {
		return OAuthResult{}, err
	}
	if u.Status != "active" {
		return OAuthResult{}, apperr.Forbidden.WithFields(map[string]any{"account": u.Status})
	}
	on, err := s.twoFAEnabledFor(ctx, uid)
	if err != nil {
		return OAuthResult{}, apperr.Internal.WithCause(err)
	}
	if on {
		ticket := secret.NewToken()
		if err := s.otpTickets.Put(ctx, secret.Hash(ticket), uid, oauthTicketTTL); err != nil {
			return OAuthResult{}, apperr.Internal.WithCause(err)
		}
		return OAuthResult{Ticket: ticket}, nil
	}
	cred, err := s.openSession(ctx, uid, "oauth:"+provider, true, ua, ip)
	return OAuthResult{Session: cred}, err
}

func (s *Service) linkOrCreate(ctx context.Context, provider string, info OAuthProfile) (string, error) {
	email := strings.ToLower(info.Email)
	u, err := s.store.userByEmail(ctx, email)
	switch {
	case err == nil:
		// Only a provider that has checked the mailbox may open an account that already exists.
		if !info.VerifiedEmail {
			return "", apperr.Conflict.WithFields(map[string]any{"email": "unverified"})
		}
		// Whoever set this password never proved they own the mailbox, so it must stop working.
		if u.EmailVerifiedAt == nil && u.PasswordHash != nil {
			if err := s.store.setPassword(ctx, u.ID, nil); err != nil {
				return "", apperr.Internal.WithCause(err)
			}
		}
	case errors.Is(err, apperr.NotFound):
		name := info.Name
		if name == "" {
			name = email
		}
		if u, err = s.store.createUser(ctx, email, name, nil); err != nil {
			return "", err
		}
	default:
		return "", apperr.Internal.WithCause(err)
	}
	if info.VerifiedEmail && u.EmailVerifiedAt == nil {
		if err := s.store.markEmailVerified(ctx, u.ID); err != nil {
			return "", apperr.Internal.WithCause(err)
		}
	}
	if err := s.store.linkOAuth(ctx, u.ID, provider, info.Sub); err != nil {
		return "", apperr.Internal.WithCause(err)
	}
	return u.ID, nil
}

// FinishOAuthOTP opens the session once the second factor is right. The ticket works once.
func (s *Service) FinishOAuthOTP(ctx context.Context, ticket, otp, ua, ip string) (User, Credentials, error) {
	key := secret.Hash(ticket)
	uid, err := s.otpTickets.Peek(ctx, key)
	if err != nil {
		return User{}, Credentials{}, apperr.BadRequest.WithMessage("Lượt đăng nhập đã hết hạn, hãy bấm Google lại.").WithFields(map[string]any{"ticket": "invalid_or_expired"})
	}
	if err := s.limiter.Allow(ctx, "oauthotp:"+uid, 10, 15*time.Minute); err != nil {
		return User{}, Credentials{}, err
	}
	if err := s.checkSecondFactor(ctx, uid, otp); err != nil {
		return User{}, Credentials{}, err
	}
	if _, err := s.otpTickets.Take(ctx, key); err != nil {
		return User{}, Credentials{}, apperr.BadRequest.WithFields(map[string]any{"ticket": "invalid_or_expired"})
	}
	u, err := s.store.userByID(ctx, uid)
	if err != nil {
		return User{}, Credentials{}, err
	}
	cred, err := s.openSession(ctx, uid, "oauth+otp", true, ua, ip)
	return u, cred, err
}
