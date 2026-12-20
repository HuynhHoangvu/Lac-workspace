package iam

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

// store is the iam module's data access. Hand-written pgx while the query
// surface is small; migrate to sqlc when it grows (ADR 0002).
type store struct{ db *pgxpool.Pool }

type User struct {
	ID              string
	Email           string
	DisplayName     string
	AvatarURL       *string
	Phone           *string
	PasswordHash    *string
	Status          string
	EmailVerifiedAt *time.Time
	CreatedAt       time.Time
	UpdatedAt       time.Time
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func (s *store) createUser(ctx context.Context, email, name string, pwHash *string) (User, error) {
	u := User{ID: id.New(), Email: email, DisplayName: name, PasswordHash: pwHash, Status: "active"}
	const q = `INSERT INTO users (id, email, display_name, password_hash)
	           VALUES ($1,$2,$3,$4)
	           RETURNING created_at, updated_at`
	err := s.db.QueryRow(ctx, q, u.ID, email, name, pwHash).Scan(&u.CreatedAt, &u.UpdatedAt)
	if isUniqueViolation(err) {
		return User{}, apperr.Conflict.WithFields(map[string]any{"email": "taken"})
	}
	return u, err
}

func (s *store) userByEmail(ctx context.Context, email string) (User, error) {
	return s.scanUser(ctx, `WHERE email = $1`, email)
}

func (s *store) userByID(ctx context.Context, uid string) (User, error) {
	return s.scanUser(ctx, `WHERE id = $1`, uid)
}

func (s *store) scanUser(ctx context.Context, where string, args ...any) (User, error) {
	const base = `SELECT id, email, display_name, avatar_url, phone, password_hash,
	                     status, email_verified_at, created_at, updated_at
	              FROM users `
	var u User
	err := s.db.QueryRow(ctx, base+where, args...).Scan(
		&u.ID, &u.Email, &u.DisplayName, &u.AvatarURL, &u.Phone, &u.PasswordHash,
		&u.Status, &u.EmailVerifiedAt, &u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, apperr.NotFound
	}
	return u, err
}

func (s *store) updateProfile(ctx context.Context, uid, name string, avatar *string) (User, error) {
	const q = `UPDATE users SET display_name = $2, avatar_url = $3, updated_at = now()
	           WHERE id = $1
	           RETURNING id, email, display_name, avatar_url, phone, password_hash,
	                     status, email_verified_at, created_at, updated_at`
	var u User
	err := s.db.QueryRow(ctx, q, uid, name, avatar).Scan(
		&u.ID, &u.Email, &u.DisplayName, &u.AvatarURL, &u.Phone, &u.PasswordHash,
		&u.Status, &u.EmailVerifiedAt, &u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, apperr.NotFound
	}
	return u, err
}

// setPassword also signs the person out everywhere and voids unused reset links, because a new
// password is how people lock out someone else. A nil hash removes password sign-in.
func (s *store) setPassword(ctx context.Context, uid string, hash *string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1`, uid, hash); err != nil {
		return err
	}
	for _, q := range []string{
		`DELETE FROM sessions WHERE user_id=$1`,
		`UPDATE mobile_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`,
		`UPDATE password_resets SET used_at=now() WHERE user_id=$1 AND used_at IS NULL`,
	} {
		if _, err := tx.Exec(ctx, q, uid); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *store) markEmailVerified(ctx context.Context, uid string) error {
	_, err := s.db.Exec(ctx, `UPDATE users SET email_verified_at = now(), updated_at = now() WHERE id = $1`, uid)
	return err
}

// ── oauth identities ───────────────────────────────────────────────────────

func (s *store) userIDByOAuth(ctx context.Context, provider, subject string) (string, error) {
	var uid string
	err := s.db.QueryRow(ctx,
		`SELECT user_id FROM oauth_identities WHERE provider=$1 AND subject=$2`, provider, subject).Scan(&uid)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.NotFound
	}
	return uid, err
}

func (s *store) linkOAuth(ctx context.Context, userID, provider, subject string) error {
	_, err := s.db.Exec(ctx,
		`INSERT INTO oauth_identities (id, user_id, provider, subject)
		 VALUES ($1,$2,$3,$4) ON CONFLICT (provider, subject) DO NOTHING`,
		id.New(), userID, provider, subject)
	return err
}

// ── sessions ───────────────────────────────────────────────────────────────

func (s *store) createSession(ctx context.Context, uid, tokenHash, ua, ip string, expires time.Time) (string, error) {
	sid := id.New()
	const q = `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip, expires_at)
	           VALUES ($1,$2,$3,$4,$5,$6)`
	_, err := s.db.Exec(ctx, q, sid, uid, tokenHash, ua, ip, expires)
	return sid, err
}

type sessionRow struct {
	ID     string
	UserID string
}

func (s *store) sessionByTokenHash(ctx context.Context, tokenHash string) (sessionRow, error) {
	const q = `SELECT id, user_id FROM sessions
	           WHERE token_hash = $1 AND expires_at > now()`
	var row sessionRow
	err := s.db.QueryRow(ctx, q, tokenHash).Scan(&row.ID, &row.UserID)
	if errors.Is(err, pgx.ErrNoRows) {
		return sessionRow{}, apperr.Unauthorized
	}
	return row, err
}

func (s *store) deleteSession(ctx context.Context, tokenHash string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, tokenHash)
	return err
}

// ── mobile sessions ──────────────────────────────────────────────────────────

type MobileSession struct {
	ID               string
	UserID           string
	DeviceLabel      string
	AccessExpiresAt  time.Time
	RefreshExpiresAt time.Time
	RevokedAt        *time.Time
	CreatedAt        time.Time
}

func (s *store) createMobileSession(ctx context.Context, uid, accessHash, refreshHash, label, ua, ip string, accessExpires, refreshExpires time.Time) (MobileSession, error) {
	m := MobileSession{ID: id.Prefixed("mob"), UserID: uid, DeviceLabel: label, AccessExpiresAt: accessExpires, RefreshExpiresAt: refreshExpires}
	err := s.db.QueryRow(ctx, `
		INSERT INTO mobile_tokens
			(id, user_id, access_hash, refresh_hash, access_expires_at, refresh_expires_at, device_label, user_agent, ip)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		RETURNING created_at`, m.ID, uid, accessHash, refreshHash, accessExpires, refreshExpires, label, ua, ip).Scan(&m.CreatedAt)
	return m, err
}

func (s *store) mobileSessionByAccessHash(ctx context.Context, accessHash string) (MobileSession, error) {
	var m MobileSession
	err := s.db.QueryRow(ctx, `
		SELECT id, user_id, device_label, access_expires_at, refresh_expires_at, revoked_at, created_at
		FROM mobile_tokens
		WHERE access_hash=$1 AND revoked_at IS NULL AND access_expires_at > now()`, accessHash).Scan(
		&m.ID, &m.UserID, &m.DeviceLabel, &m.AccessExpiresAt, &m.RefreshExpiresAt, &m.RevokedAt, &m.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return MobileSession{}, apperr.Unauthorized
	}
	return m, err
}

func (s *store) rotateMobileSession(ctx context.Context, refreshHash, newAccessHash, newRefreshHash string, accessExpires, refreshExpires time.Time) (MobileSession, error) {
	var m MobileSession
	err := s.db.QueryRow(ctx, `
		UPDATE mobile_tokens
		SET access_hash=$2, refresh_hash=$3, access_expires_at=$4, refresh_expires_at=$5, updated_at=now()
		WHERE refresh_hash=$1 AND revoked_at IS NULL AND refresh_expires_at > now()
		RETURNING id, user_id, device_label, access_expires_at, refresh_expires_at, revoked_at, created_at`,
		refreshHash, newAccessHash, newRefreshHash, accessExpires, refreshExpires).Scan(
		&m.ID, &m.UserID, &m.DeviceLabel, &m.AccessExpiresAt, &m.RefreshExpiresAt, &m.RevokedAt, &m.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return MobileSession{}, apperr.Unauthorized.WithFields(map[string]any{"refresh_token": "invalid_or_expired"})
	}
	return m, err
}

func (s *store) revokeMobileSessionByAccess(ctx context.Context, uid, accessHash string) error {
	_, err := s.db.Exec(ctx, `UPDATE mobile_tokens SET revoked_at=now(), updated_at=now()
		WHERE user_id=$1 AND access_hash=$2 AND revoked_at IS NULL`, uid, accessHash)
	return err
}

func (s *store) revokeMobileSession(ctx context.Context, uid, sessionID string) error {
	cmd, err := s.db.Exec(ctx, `UPDATE mobile_tokens SET revoked_at=now(), updated_at=now()
		WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL`, sessionID, uid)
	if err == nil && cmd.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return err
}

func (s *store) listMobileSessions(ctx context.Context, uid string) ([]MobileSession, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, user_id, device_label, access_expires_at, refresh_expires_at, revoked_at, created_at
		FROM mobile_tokens WHERE user_id=$1 ORDER BY created_at DESC`, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MobileSession{}
	for rows.Next() {
		var m MobileSession
		if err := rows.Scan(&m.ID, &m.UserID, &m.DeviceLabel, &m.AccessExpiresAt, &m.RefreshExpiresAt, &m.RevokedAt, &m.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// ── one-time tokens (email verification + password reset) ───────────────────

func (s *store) putToken(ctx context.Context, table, uid, tokenHash string, ttl time.Duration) error {
	q := `INSERT INTO ` + table + ` (id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)`
	_, err := s.db.Exec(ctx, q, id.New(), uid, tokenHash, time.Now().Add(ttl))
	return err
}

// consumeToken marks a token used and returns its user id. It fails if the
// token is unknown, expired or already used.
func (s *store) consumeToken(ctx context.Context, table, tokenHash string) (string, error) {
	q := `UPDATE ` + table + ` SET used_at = now()
	      WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
	      RETURNING user_id`
	var uid string
	err := s.db.QueryRow(ctx, q, tokenHash).Scan(&uid)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.BadRequest.WithFields(map[string]any{"token": "invalid_or_expired"})
	}
	return uid, err
}
