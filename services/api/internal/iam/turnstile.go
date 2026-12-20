package iam

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
)

// TurnstileVerifyURL is a variable so that tests can point it at a local server.
var TurnstileVerifyURL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

const (
	loginFailWindow   = 15 * time.Minute
	loginFailsAllowed = 3 // wrong passwords before a login needs the Cloudflare check
)

// Turnstile is the Cloudflare "are you a person" check. Off until both keys are set.
type Turnstile struct {
	SiteKey   string
	SecretKey string
}

func (t Turnstile) enabled() bool { return t.SiteKey != "" && t.SecretKey != "" }

var (
	errCaptchaRequired = apperr.New(http.StatusForbidden, "CAPTCHA_REQUIRED", "Hãy xác nhận bạn không phải robot rồi thử lại.")
	turnstileHTTP      = &http.Client{Timeout: 5 * time.Second}
)

func (t Turnstile) check(ctx context.Context, token, ip string) error {
	if !t.enabled() {
		return nil
	}
	if token == "" {
		return errCaptchaRequired
	}
	form := url.Values{"secret": {t.SecretKey}, "response": {token}, "remoteip": {ip}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, TurnstileVerifyURL, strings.NewReader(form.Encode()))
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := turnstileHTTP.Do(req)
	if err != nil {
		return captchaUnavailable(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var out struct {
		Success bool     `json:"success"`
		Codes   []string `json:"error-codes"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return captchaUnavailable(err)
	}
	if !out.Success {
		return errCaptchaRequired.WithCause(errors.New(strings.Join(out.Codes, ",")))
	}
	return nil
}

func captchaUnavailable(err error) error {
	return apperr.New(http.StatusServiceUnavailable, "CAPTCHA_UNAVAILABLE", "Chưa kiểm tra được với Cloudflare, hãy thử lại sau ít phút.").WithCause(err)
}
