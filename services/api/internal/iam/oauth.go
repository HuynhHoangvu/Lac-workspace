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
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/secret"
)

const (
	googleAuthURL     = "https://accounts.google.com/o/oauth2/v2/auth"
	googleTokenURL    = "https://oauth2.googleapis.com/token"
	googleUserInfoURL = "https://www.googleapis.com/oauth2/v2/userinfo"
	facebookAuthURL   = "https://www.facebook.com/v20.0/dialog/oauth"
	facebookTokenURL  = "https://graph.facebook.com/v20.0/oauth/access_token"
	facebookUserURL   = "https://graph.facebook.com/me"
	oauthStateTTL     = 10 * time.Minute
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

// AuthCodeURL stores a fresh state nonce and returns the provider consent URL.
func (o *OAuth) AuthCodeURL(ctx context.Context, provider string) (string, error) {
	if !o.ProviderEnabled(provider) {
		return "", apperr.NotFound
	}
	state := secret.NewToken()
	if err := o.states.Put(ctx, state, "1", oauthStateTTL); err != nil {
		return "", apperr.Internal.WithCause(err)
	}
	clientID := o.googleID
	scope := "openid email profile"
	authURL := googleAuthURL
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
	return authURL + "?" + q.Encode(), nil
}

type OAuthProfile struct {
	Sub           string `json:"id"`
	Email         string `json:"email"`
	VerifiedEmail bool   `json:"verified_email"`
	Name          string `json:"name"`
}

// Exchange validates state, swaps the code for a token, and returns the profile.
func (o *OAuth) Exchange(ctx context.Context, provider, code, state string) (OAuthProfile, error) {
	if !o.ProviderEnabled(provider) {
		return OAuthProfile{}, apperr.NotFound
	}
	if _, err := o.states.Take(ctx, state); err != nil {
		return OAuthProfile{}, apperr.BadRequest.WithFields(map[string]any{"state": "invalid_or_expired"})
	}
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
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, googleTokenURL, strings.NewReader(form.Encode()))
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

	uReq, _ := http.NewRequestWithContext(ctx, http.MethodGet, googleUserInfoURL, nil)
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

// WebRedirectURL is where the callback handler should send the browser.
func (o *OAuth) WebRedirectURL() string { return o.webBaseURL + "/" }

// CompleteOAuth resolves (or provisions) the local account for an external
// profile and opens a session. Returns the credentials to set as a cookie.
func (s *Service) CompleteOAuth(ctx context.Context, provider string, info OAuthProfile, ua, ip string) (Credentials, error) {
	email := strings.ToLower(info.Email)

	uid, err := s.store.userIDByOAuth(ctx, provider, info.Sub)
	if err != nil { // not linked yet
		if u, e := s.store.userByEmail(ctx, email); e == nil {
			uid = u.ID // link to the existing account with this email
		} else {
			name := info.Name
			if name == "" {
				name = email
			}
			u, e := s.store.createUser(ctx, email, name, nil)
			if e != nil {
				return Credentials{}, e
			}
			uid = u.ID
		}
		if e := s.store.linkOAuth(ctx, uid, provider, info.Sub); e != nil {
			return Credentials{}, apperr.Internal.WithCause(e)
		}
	}
	if info.VerifiedEmail {
		_ = s.store.markEmailVerified(ctx, uid)
	}

	raw := secret.NewToken()
	expires := time.Now().Add(s.sessionTTL)
	if _, err := s.store.createSession(ctx, uid, secret.Hash(raw), ua, ip, expires); err != nil {
		return Credentials{}, apperr.Internal.WithCause(err)
	}
	s.audit.Record(reqctx.WithIdentity(ctx, reqctx.Identity{UserID: uid}), "user.login", "user", uid,
		map[string]any{"method": "oauth:" + provider})
	return Credentials{Token: raw, Expires: expires}, nil
}
