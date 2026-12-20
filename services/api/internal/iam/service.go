package iam

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/audit"
	"github.com/lark-platform/api/shared/mail"
	"github.com/lark-platform/api/shared/ratelimit"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/secret"
	"github.com/lark-platform/api/shared/totp"
)

const (
	tblEmailVerif = "email_verifications"
	tblPwReset    = "password_resets"

	emailVerifyTTL   = 48 * time.Hour
	pwResetTTL       = 1 * time.Hour
	mobileAccessTTL  = 15 * time.Minute
	mobileRefreshTTL = 30 * 24 * time.Hour
)

// Service holds the iam business logic. Construct it via New.
type Service struct {
	store      *store
	mail       mail.Sender
	limiter    *ratelimit.Limiter
	audit      *audit.Recorder
	oauth      *OAuth // nil when no provider is configured
	sessionTTL time.Duration
	webBaseURL string
	totpBox    *totp.Box // nil when TOTP_ENC_KEY is unset: 2FA cannot be enabled
}

// OAuthEnabled reports whether an external login provider is configured.
func (s *Service) OAuthEnabled() bool { return s.oauth != nil }

func (s *Service) OAuthProviderEnabled(provider string) bool {
	return s.oauth != nil && s.oauth.ProviderEnabled(provider)
}

// Credentials issued to the caller after a successful login.
type Credentials struct {
	Token   string
	Expires time.Time
}

type MobileCredentials struct {
	AccessToken  string
	RefreshToken string
	ExpiresIn    int64
	Session      MobileSession
}

func (s *Service) authenticate(ctx context.Context, email, password, otp, ip string) (User, error) {
	if err := s.limiter.Allow(ctx, "login:"+ip, 10, time.Minute); err != nil {
		return User{}, err
	}
	// Per-account cap stops a distributed guess against one email that per-IP limits miss.
	if err := s.limiter.Allow(ctx, "loginemail:"+strings.ToLower(strings.TrimSpace(email)), 10, 15*time.Minute); err != nil {
		return User{}, err
	}
	u, err := s.store.userByEmail(ctx, email)
	if err != nil || u.PasswordHash == nil {
		return User{}, apperr.Unauthorized.WithFields(map[string]any{"credentials": "invalid"})
	}
	ok, err := secret.VerifyPassword(password, *u.PasswordHash)
	if err != nil || !ok {
		return User{}, apperr.Unauthorized.WithFields(map[string]any{"credentials": "invalid"})
	}
	if u.Status != "active" {
		return User{}, apperr.Forbidden.WithFields(map[string]any{"account": u.Status})
	}
	if err := s.checkSecondFactor(ctx, u.ID, otp); err != nil {
		return User{}, err
	}
	return u, nil
}

// Register creates an unverified account and emails a verification link.
func (s *Service) Register(ctx context.Context, email, password, name, ip string) (User, error) {
	if err := s.limiter.Allow(ctx, "register:"+ip, 5, time.Hour); err != nil {
		return User{}, err
	}
	if len(password) < 8 {
		return User{}, apperr.Validation.WithFields(map[string]any{"password": "min=8"})
	}
	hash, err := secret.HashPassword(password)
	if err != nil {
		return User{}, apperr.Internal.WithCause(err)
	}
	u, err := s.store.createUser(ctx, email, name, &hash)
	if err != nil {
		return User{}, err
	}
	if err := s.sendVerification(ctx, u); err != nil {
		return User{}, err
	}
	s.audit.Record(ctx, "user.registered", "user", u.ID, nil)
	return u, nil
}

func (s *Service) sendVerification(ctx context.Context, u User) error {
	raw := secret.NewToken()
	if err := s.store.putToken(ctx, tblEmailVerif, u.ID, secret.Hash(raw), emailVerifyTTL); err != nil {
		return apperr.Internal.WithCause(err)
	}
	link := fmt.Sprintf("%s/verify-email?token=%s", s.webBaseURL, raw)
	return s.mail.Send(ctx, mail.Message{
		To:      u.Email,
		Subject: "Verify your email",
		Body:    "Confirm your address: " + link,
	})
}

// VerifyEmail consumes a verification token.
func (s *Service) VerifyEmail(ctx context.Context, rawToken string) error {
	uid, err := s.store.consumeToken(ctx, tblEmailVerif, secret.Hash(rawToken))
	if err != nil {
		return err
	}
	if err := s.store.markEmailVerified(ctx, uid); err != nil {
		return apperr.Internal.WithCause(err)
	}
	return nil
}

// Login verifies credentials and opens a session. The returned token is the raw
// value to set as the session cookie; only its hash is stored.
func (s *Service) Login(ctx context.Context, email, password, otp, ua, ip string) (User, Credentials, error) {
	u, err := s.authenticate(ctx, email, password, otp, ip)
	if err != nil {
		return User{}, Credentials{}, err
	}

	raw := secret.NewToken()
	expires := time.Now().Add(s.sessionTTL)
	if _, err := s.store.createSession(ctx, u.ID, secret.Hash(raw), ua, ip, expires); err != nil {
		return User{}, Credentials{}, apperr.Internal.WithCause(err)
	}
	s.audit.Record(reqctx.WithIdentity(ctx, reqctx.Identity{UserID: u.ID}), "user.login", "user", u.ID, nil)
	return u, Credentials{Token: raw, Expires: expires}, nil
}

func (s *Service) IssueMobileToken(ctx context.Context, email, password, otp, deviceLabel, ua, ip string) (User, MobileCredentials, error) {
	u, err := s.authenticate(ctx, email, password, otp, ip)
	if err != nil {
		return User{}, MobileCredentials{}, err
	}
	access, refresh := secret.NewToken(), secret.NewToken()
	now := time.Now().UTC()
	m, err := s.store.createMobileSession(ctx, u.ID, secret.Hash(access), secret.Hash(refresh), deviceLabel, ua, ip, now.Add(mobileAccessTTL), now.Add(mobileRefreshTTL))
	if err != nil {
		return User{}, MobileCredentials{}, apperr.Internal.WithCause(err)
	}
	s.audit.Record(reqctx.WithIdentity(ctx, reqctx.Identity{UserID: u.ID}), "mobile_session.created", "mobile_session", m.ID, nil)
	return u, MobileCredentials{AccessToken: access, RefreshToken: refresh, ExpiresIn: int64(mobileAccessTTL.Seconds()), Session: m}, nil
}

func (s *Service) RefreshMobileToken(ctx context.Context, rawRefresh string) (MobileCredentials, error) {
	access, refresh := secret.NewToken(), secret.NewToken()
	now := time.Now().UTC()
	m, err := s.store.rotateMobileSession(ctx, secret.Hash(rawRefresh), secret.Hash(access), secret.Hash(refresh), now.Add(mobileAccessTTL), now.Add(mobileRefreshTTL))
	if err != nil {
		return MobileCredentials{}, err
	}
	return MobileCredentials{AccessToken: access, RefreshToken: refresh, ExpiresIn: int64(mobileAccessTTL.Seconds()), Session: m}, nil
}

// ResolvePrincipal lets authz accept mobile access tokens as human bearer credentials.
func (s *Service) ResolvePrincipal(ctx context.Context, rawAccess string) (reqctx.Identity, string, error) {
	m, err := s.store.mobileSessionByAccessHash(ctx, secret.Hash(rawAccess))
	if err != nil {
		return reqctx.Identity{}, "", err
	}
	return reqctx.Identity{UserID: m.UserID, SessionID: m.ID, Kind: "user"}, "", nil
}

func (s *Service) RevokeCurrentMobileToken(ctx context.Context, rawAccess string) error {
	return s.store.revokeMobileSessionByAccess(ctx, reqctx.UserID(ctx), secret.Hash(rawAccess))
}

func (s *Service) ListMobileSessions(ctx context.Context) ([]MobileSession, error) {
	return s.store.listMobileSessions(ctx, reqctx.UserID(ctx))
}

func (s *Service) RevokeMobileSession(ctx context.Context, sessionID string) error {
	return s.store.revokeMobileSession(ctx, reqctx.UserID(ctx), sessionID)
}

// Logout revokes the session behind the given raw cookie value.
func (s *Service) Logout(ctx context.Context, rawToken string) error {
	return s.store.deleteSession(ctx, secret.Hash(rawToken))
}

// ResolveSession implements authz.SessionResolver.
func (s *Service) ResolveSession(ctx context.Context, tokenHash string) (reqctx.Identity, error) {
	row, err := s.store.sessionByTokenHash(ctx, tokenHash)
	if err != nil {
		return reqctx.Identity{}, err
	}
	return reqctx.Identity{UserID: row.UserID, SessionID: row.ID}, nil
}

// GetMe returns the current user.
func (s *Service) GetMe(ctx context.Context, uid string) (User, error) {
	return s.store.userByID(ctx, uid)
}

// EmailByUserID implements workspace.UserDirectory.
func (s *Service) EmailByUserID(ctx context.Context, uid string) (string, error) {
	u, err := s.store.userByID(ctx, uid)
	if err != nil {
		return "", err
	}
	return u.Email, nil
}

// ProvisionServiceUser creates a passwordless, pre-verified "shadow" account
// that backs a non-human principal (an API key or a bot). Implements
// platform.UserProvisioner.
func (s *Service) ProvisionServiceUser(ctx context.Context, email, name string) (string, error) {
	u, err := s.store.createUser(ctx, email, name, nil)
	if err != nil {
		return "", err
	}
	_ = s.store.markEmailVerified(ctx, u.ID)
	return u.ID, nil
}

// UpdateProfile updates the current user's display name and avatar.
func (s *Service) UpdateProfile(ctx context.Context, uid, name string, avatar *string) (User, error) {
	return s.store.updateProfile(ctx, uid, name, avatar)
}

// RequestPasswordReset always succeeds from the caller's point of view so email
// addresses cannot be enumerated (blueprint §9).
func (s *Service) RequestPasswordReset(ctx context.Context, email string) {
	_ = s.limiter.Allow(ctx, "pwreset:"+email, 5, time.Hour)
	u, err := s.store.userByEmail(ctx, email)
	if err != nil {
		return
	}
	raw := secret.NewToken()
	if err := s.store.putToken(ctx, tblPwReset, u.ID, secret.Hash(raw), pwResetTTL); err != nil {
		return
	}
	link := fmt.Sprintf("%s/reset-password?token=%s", s.webBaseURL, raw)
	_ = s.mail.Send(ctx, mail.Message{To: u.Email, Subject: "Reset your password", Body: "Reset: " + link})
}

// ResetPassword consumes a reset token and sets a new password.
func (s *Service) ResetPassword(ctx context.Context, rawToken, newPassword string) error {
	if len(newPassword) < 8 {
		return apperr.Validation.WithFields(map[string]any{"password": "min=8"})
	}
	uid, err := s.store.consumeToken(ctx, tblPwReset, secret.Hash(rawToken))
	if err != nil {
		return err
	}
	hash, err := secret.HashPassword(newPassword)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if err := s.store.setPassword(ctx, uid, hash); err != nil {
		return apperr.Internal.WithCause(err)
	}
	s.audit.Record(reqctx.WithIdentity(ctx, reqctx.Identity{UserID: uid}), "user.password_reset", "user", uid, nil)
	return nil
}
