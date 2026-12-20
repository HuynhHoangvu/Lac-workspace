package iam

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/secret"
	"github.com/lark-platform/api/shared/totp"
)

const recoveryCodeCount = 8

type TwoFASetup struct {
	Secret     string `json:"secret"`
	OTPAuthURL string `json:"otpauth_url"`
}

func (s *Service) twoFAEnabledFor(ctx context.Context, uid string) (bool, error) {
	var enabled bool
	err := s.store.db.QueryRow(ctx, `SELECT enabled FROM user_totp WHERE user_id=$1`, uid).Scan(&enabled)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return enabled, err
}

// TwoFAStatus reports whether 2FA is on for the caller and whether the server can offer it at all.
func (s *Service) TwoFAStatus(ctx context.Context) (enabled, available bool, err error) {
	enabled, err = s.twoFAEnabledFor(ctx, reqctx.UserID(ctx))
	return enabled, s.totpBox != nil, wrapErr(err)
}

// TwoFASetup creates (or replaces a not-yet-confirmed) secret. Nothing is enforced until TwoFAEnable.
func (s *Service) TwoFASetup(ctx context.Context) (TwoFASetup, error) {
	if s.totpBox == nil {
		return TwoFASetup{}, apperr.New(http.StatusNotImplemented, "NOT_IMPLEMENTED", "Two-factor authentication is not configured")
	}
	uid := reqctx.UserID(ctx)
	if on, err := s.twoFAEnabledFor(ctx, uid); err != nil {
		return TwoFASetup{}, wrapErr(err)
	} else if on {
		return TwoFASetup{}, apperr.Validation.WithFields(map[string]any{"two_fa": "already enabled"})
	}
	sec, err := totp.NewSecret()
	if err != nil {
		return TwoFASetup{}, apperr.Internal.WithCause(err)
	}
	sealed, err := s.totpBox.Seal(sec)
	if err != nil {
		return TwoFASetup{}, apperr.Internal.WithCause(err)
	}
	if _, err := s.store.db.Exec(ctx, `INSERT INTO user_totp(user_id, secret_enc) VALUES ($1,$2)
		ON CONFLICT (user_id) DO UPDATE SET secret_enc=EXCLUDED.secret_enc, last_step=0, created_at=now()`, uid, sealed); err != nil {
		return TwoFASetup{}, wrapErr(err)
	}
	email, _ := s.EmailByUserID(ctx, uid)
	return TwoFASetup{Secret: sec, OTPAuthURL: totp.URL("LẠC", email, sec)}, nil
}

func (s *Service) loadSecret(ctx context.Context, uid string) (secretPlain string, enabled bool, err error) {
	var sealed string
	if err = s.store.db.QueryRow(ctx, `SELECT secret_enc, enabled FROM user_totp WHERE user_id=$1`, uid).Scan(&sealed, &enabled); err != nil {
		return "", false, err
	}
	if s.totpBox == nil {
		return "", enabled, errors.New("totp key not configured")
	}
	secretPlain, err = s.totpBox.Open(sealed)
	return secretPlain, enabled, err
}

// TwoFAEnable confirms the first code from the authenticator, turns 2FA on and returns the
// one-time recovery codes (shown once; only their hashes are stored).
func (s *Service) TwoFAEnable(ctx context.Context, code string) ([]string, error) {
	uid := reqctx.UserID(ctx)
	sec, enabled, err := s.loadSecret(ctx, uid)
	if errors.Is(err, pgx.ErrNoRows) || enabled {
		return nil, apperr.Validation.WithFields(map[string]any{"two_fa": "run setup first or already enabled"})
	}
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	step, ok := totp.Verify(sec, code, time.Now())
	if !ok {
		return nil, apperr.Validation.WithFields(map[string]any{"code": "invalid"})
	}
	codes := make([]string, recoveryCodeCount)
	tx, err := s.store.db.Begin(ctx)
	if err != nil {
		return nil, wrapErr(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `DELETE FROM user_recovery_codes WHERE user_id=$1`, uid); err != nil {
		return nil, wrapErr(err)
	}
	for i := range codes {
		raw := secret.NewToken()
		codes[i] = strings.ToLower(raw[:5] + "-" + raw[5:10])
		if _, err := tx.Exec(ctx, `INSERT INTO user_recovery_codes(user_id, code_hash) VALUES ($1,$2)`, uid, secret.Hash(codes[i])); err != nil {
			return nil, wrapErr(err)
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE user_totp SET enabled=true, last_step=$2 WHERE user_id=$1`, uid, step); err != nil {
		return nil, wrapErr(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, wrapErr(err)
	}
	s.audit.Record(ctx, "user.2fa_enabled", "user", uid, nil)
	return codes, nil
}

// TwoFADisable needs both the password and a valid second factor, so a stolen session alone
// cannot switch protection off.
func (s *Service) TwoFADisable(ctx context.Context, password, code string) error {
	uid := reqctx.UserID(ctx)
	u, err := s.store.userByID(ctx, uid)
	if err != nil || u.PasswordHash == nil {
		return apperr.Forbidden
	}
	if ok, err := secret.VerifyPassword(password, *u.PasswordHash); err != nil || !ok {
		return apperr.Unauthorized.WithFields(map[string]any{"credentials": "invalid"})
	}
	if err := s.checkSecondFactor(ctx, uid, code); err != nil {
		return err
	}
	if _, err := s.store.db.Exec(ctx, `DELETE FROM user_totp WHERE user_id=$1`, uid); err != nil {
		return wrapErr(err)
	}
	s.audit.Record(ctx, "user.2fa_disabled", "user", uid, nil)
	return nil
}

// checkSecondFactor passes when the user has no 2FA. Otherwise it needs a fresh TOTP code
// (each 30 s step usable once) or an unused recovery code. It fails closed if the key is missing.
func (s *Service) checkSecondFactor(ctx context.Context, uid, input string) error {
	enabled, err := s.twoFAEnabledFor(ctx, uid)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if !enabled {
		return nil
	}
	input = strings.TrimSpace(input)
	if input == "" {
		return apperr.Unauthorized.WithFields(map[string]any{"otp": "required"})
	}
	sec, _, err := s.loadSecret(ctx, uid)
	if err != nil {
		return apperr.Internal.WithCause(fmt.Errorf("2fa enabled but secret unavailable: %w", err))
	}
	if step, ok := totp.Verify(sec, input, time.Now()); ok {
		tag, err := s.store.db.Exec(ctx, `UPDATE user_totp SET last_step=$2 WHERE user_id=$1 AND last_step < $2`, uid, step)
		if err != nil {
			return apperr.Internal.WithCause(err)
		}
		if tag.RowsAffected() == 1 {
			return nil
		}
		return apperr.Unauthorized.WithFields(map[string]any{"otp": "invalid"}) // replayed code
	}
	tag, err := s.store.db.Exec(ctx, `UPDATE user_recovery_codes SET used_at=now()
		WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL`, uid, secret.Hash(strings.ToLower(input)))
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if tag.RowsAffected() == 1 {
		s.audit.Record(reqctx.WithIdentity(ctx, reqctx.Identity{UserID: uid}), "user.2fa_recovery_used", "user", uid, nil)
		return nil
	}
	return apperr.Unauthorized.WithFields(map[string]any{"otp": "invalid"})
}

func wrapErr(err error) error {
	if err == nil {
		return nil
	}
	var ae *apperr.Error
	if errors.As(err, &ae) {
		return err
	}
	return apperr.Internal.WithCause(err)
}

// ── HTTP ────────────────────────────────────────────────────────────────────

type codeReq struct {
	Code string `json:"code" validate:"required,max=32"`
}
type disableReq struct {
	Password string `json:"password" validate:"required"`
	Code     string `json:"code" validate:"required,max=32"`
}

func (h *handler) twoFAStatus(w http.ResponseWriter, r *http.Request) {
	enabled, available, err := h.svc.TwoFAStatus(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]bool{"enabled": enabled, "available": available})
}

func (h *handler) twoFASetup(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.TwoFASetup(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, out)
}

func (h *handler) twoFAEnable(w http.ResponseWriter, r *http.Request) {
	var in codeReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	codes, err := h.svc.TwoFAEnable(r.Context(), in.Code)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{"recovery_codes": codes})
}

func (h *handler) twoFADisable(w http.ResponseWriter, r *http.Request) {
	var in disableReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.TwoFADisable(r.Context(), in.Password, in.Code); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}
