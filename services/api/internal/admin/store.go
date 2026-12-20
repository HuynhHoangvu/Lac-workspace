package admin

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
)

// store reads across module tables on purpose: the admin console is the one
// place that reports on the whole tenant. Writes are limited to tenant_settings,
// membership status, invitations and sessions.
type store struct{ db *pgxpool.Pool }

// ── settings ──────────────────────────────────────────────────────────────

func (s *store) getSettings(ctx context.Context, tid string) (Settings, error) {
	var company, products, security []byte
	var updated time.Time
	err := s.db.QueryRow(ctx,
		`SELECT company, products, security, updated_at FROM tenant_settings WHERE tenant_id=$1`, tid).
		Scan(&company, &products, &security, &updated)
	st := Settings{Products: Products{}, Security: defaultSecurity()}
	if errors.Is(err, pgx.ErrNoRows) {
		return st, nil
	}
	if err != nil {
		return Settings{}, err
	}
	st.UpdatedAt = &updated
	_ = json.Unmarshal(company, &st.Company)
	_ = json.Unmarshal(products, &st.Products)
	if len(security) > 2 {
		_ = json.Unmarshal(security, &st.Security)
	}
	if st.Security.InviteDomains == nil {
		st.Security.InviteDomains = []string{}
	}
	return st, nil
}

// putSetting upserts one JSONB column ("company" | "products" | "security").
func (s *store) putSetting(ctx context.Context, tid, column string, val any, by string) error {
	switch column {
	case "company", "products", "security":
	default:
		return apperr.Internal
	}
	raw, err := json.Marshal(val)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(ctx,
		`INSERT INTO tenant_settings (tenant_id, `+column+`, updated_by, updated_at)
		 VALUES ($1, $2, $3, now())
		 ON CONFLICT (tenant_id) DO UPDATE
		 SET `+column+` = EXCLUDED.`+column+`, updated_by = EXCLUDED.updated_by, updated_at = now()`,
		tid, raw, by)
	return err
}

func (s *store) sessionCreatedAt(ctx context.Context, sessionID string) (time.Time, error) {
	var t time.Time
	err := s.db.QueryRow(ctx,
		`SELECT created_at FROM sessions WHERE id=$1
		 UNION ALL
		 SELECT created_at FROM mobile_tokens WHERE id=$1
		 LIMIT 1`, sessionID).Scan(&t)
	return t, err
}

// ── overview ──────────────────────────────────────────────────────────────

type Overview struct {
	MembersActive    int    `json:"members_active"`
	MembersSuspended int    `json:"members_suspended"`
	Admins           int    `json:"admins"`
	Guests           int    `json:"guests"`
	InvitesPending   int    `json:"invites_pending"`
	Departments      int    `json:"departments"`
	StorageBytes     int64  `json:"storage_bytes"`
	Files            int    `json:"files"`
	Messages7d       int    `json:"messages_7d"`
	Docs7d           int    `json:"docs_7d"`
	Records7d        int    `json:"records_7d"`
	Meetings7d       int    `json:"meetings_7d"`
	Plan             string `json:"plan"`
}

func (s *store) overview(ctx context.Context, tid string) (Overview, error) {
	var o Overview
	err := s.db.QueryRow(ctx, `
		SELECT
		  (SELECT count(*) FROM memberships WHERE tenant_id=$1 AND status='active'),
		  (SELECT count(*) FROM memberships WHERE tenant_id=$1 AND status='suspended'),
		  (SELECT count(*) FROM memberships WHERE tenant_id=$1 AND status='active' AND role IN ('OWNER','ADMIN')),
		  (SELECT count(*) FROM memberships WHERE tenant_id=$1 AND status='active' AND role='GUEST'),
		  (SELECT count(*) FROM invitations WHERE tenant_id=$1 AND status='pending' AND expires_at > now()),
		  (SELECT count(*) FROM departments WHERE tenant_id=$1),
		  (SELECT coalesce(sum(size_bytes),0) FROM files WHERE tenant_id=$1 AND status='ready'),
		  (SELECT count(*) FROM files WHERE tenant_id=$1 AND status='ready'),
		  (SELECT count(*) FROM messages WHERE tenant_id=$1 AND created_at > now() - interval '7 days' AND deleted_at IS NULL),
		  (SELECT count(*) FROM documents WHERE tenant_id=$1 AND created_at > now() - interval '7 days'),
		  (SELECT count(*) FROM records WHERE tenant_id=$1 AND created_at > now() - interval '7 days'),
		  (SELECT count(*) FROM meetings WHERE tenant_id=$1 AND created_at > now() - interval '7 days')`, tid).
		Scan(&o.MembersActive, &o.MembersSuspended, &o.Admins, &o.Guests, &o.InvitesPending, &o.Departments,
			&o.StorageBytes, &o.Files, &o.Messages7d, &o.Docs7d, &o.Records7d, &o.Meetings7d)
	o.Plan = "free"
	return o, err
}

// ── analytics ─────────────────────────────────────────────────────────────

type DayPoint struct {
	Day         string `json:"day"` // YYYY-MM-DD (UTC)
	ActiveUsers int    `json:"active_users"`
	Messages    int    `json:"messages"`
	Docs        int    `json:"docs"`
	Records     int    `json:"records"`
	Meetings    int    `json:"meetings"`
}

// analytics returns one point per UTC day for the last `days` days. An active
// user is anyone who sent a message, created a doc/record/meeting, or produced
// a tenant audit event that day.
func (s *store) analytics(ctx context.Context, tid string, days int) ([]DayPoint, error) {
	rows, err := s.db.Query(ctx, `
		WITH d AS (
		  SELECT generate_series((now() AT TIME ZONE 'UTC')::date - ($2::int - 1), (now() AT TIME ZONE 'UTC')::date, '1 day')::date AS day
		),
		acts AS (
		  SELECT (created_at AT TIME ZONE 'UTC')::date AS day, sender_id AS uid, 'm' AS k FROM messages
		   WHERE tenant_id=$1 AND deleted_at IS NULL AND created_at > now() - make_interval(days => $2)
		  UNION ALL
		  SELECT (created_at AT TIME ZONE 'UTC')::date, created_by, 'd' FROM documents
		   WHERE tenant_id=$1 AND created_at > now() - make_interval(days => $2)
		  UNION ALL
		  SELECT (created_at AT TIME ZONE 'UTC')::date, created_by, 'r' FROM records
		   WHERE tenant_id=$1 AND created_at > now() - make_interval(days => $2)
		  UNION ALL
		  SELECT (created_at AT TIME ZONE 'UTC')::date, created_by, 'g' FROM meetings
		   WHERE tenant_id=$1 AND created_at > now() - make_interval(days => $2)
		  UNION ALL
		  SELECT (created_at AT TIME ZONE 'UTC')::date, actor_id, 'a' FROM audit_logs
		   WHERE tenant_id=$1 AND created_at > now() - make_interval(days => $2)
		)
		SELECT to_char(d.day, 'YYYY-MM-DD'),
		       count(DISTINCT a.uid),
		       count(*) FILTER (WHERE a.k='m'),
		       count(*) FILTER (WHERE a.k='d'),
		       count(*) FILTER (WHERE a.k='r'),
		       count(*) FILTER (WHERE a.k='g')
		FROM d LEFT JOIN acts a ON a.day = d.day
		GROUP BY d.day ORDER BY d.day`, tid, days)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []DayPoint
	for rows.Next() {
		var p DayPoint
		if err := rows.Scan(&p.Day, &p.ActiveUsers, &p.Messages, &p.Docs, &p.Records, &p.Meetings); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// ── invitations ───────────────────────────────────────────────────────────

type Invitation struct {
	ID          string    `json:"id"`
	Email       string    `json:"email"`
	Role        string    `json:"role"`
	Status      string    `json:"status"` // pending | accepted | revoked | expired
	InvitedBy   string    `json:"invited_by"`
	InviterName string    `json:"inviter_name"`
	ExpiresAt   time.Time `json:"expires_at"`
	CreatedAt   time.Time `json:"created_at"`
}

func (s *store) listInvitations(ctx context.Context, tid, status string) ([]Invitation, error) {
	rows, err := s.db.Query(ctx, `
		SELECT i.id, i.email, i.role,
		       CASE WHEN i.status='pending' AND i.expires_at <= now() THEN 'expired' ELSE i.status END,
		       i.invited_by, coalesce(u.display_name, ''), i.expires_at, i.created_at
		FROM invitations i LEFT JOIN users u ON u.id = i.invited_by
		WHERE i.tenant_id=$1
		ORDER BY i.created_at DESC LIMIT 500`, tid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Invitation{}
	for rows.Next() {
		var i Invitation
		if err := rows.Scan(&i.ID, &i.Email, &i.Role, &i.Status, &i.InvitedBy, &i.InviterName, &i.ExpiresAt, &i.CreatedAt); err != nil {
			return nil, err
		}
		if status == "" || i.Status == status {
			out = append(out, i)
		}
	}
	return out, rows.Err()
}

func (s *store) revokeInvitation(ctx context.Context, tid, invID string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE invitations SET status='revoked' WHERE id=$1 AND tenant_id=$2 AND status='pending'`, invID, tid)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

// renewInvitation swaps in a fresh token and expiry for a pending (possibly
// expired) invitation and returns its email.
func (s *store) renewInvitation(ctx context.Context, tid, invID, tokenHash string, expires time.Time) (string, error) {
	var email string
	err := s.db.QueryRow(ctx,
		`UPDATE invitations SET token_hash=$3, expires_at=$4
		 WHERE id=$1 AND tenant_id=$2 AND status='pending'
		 RETURNING email`, invID, tid, tokenHash, expires).Scan(&email)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.NotFound
	}
	return email, err
}

// ── members ───────────────────────────────────────────────────────────────

// memberStatusRole returns a member's role and status (any status but removed).
func (s *store) memberStatusRole(ctx context.Context, tid, uid string) (role, status string, err error) {
	err = s.db.QueryRow(ctx,
		`SELECT role, status FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND status <> 'removed'`, tid, uid).
		Scan(&role, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", apperr.NotFound
	}
	return role, status, err
}

func (s *store) countActiveOwners(ctx context.Context, tid string) (int, error) {
	var n int
	err := s.db.QueryRow(ctx,
		`SELECT count(*) FROM memberships WHERE tenant_id=$1 AND role='OWNER' AND status='active'`, tid).Scan(&n)
	return n, err
}

func (s *store) setMemberStatus(ctx context.Context, tid, uid, from, to string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE memberships SET status=$4 WHERE tenant_id=$1 AND user_id=$2 AND status=$3`, tid, uid, from, to)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.Conflict.WithFields(map[string]any{"status": "member is not " + from})
	}
	return nil
}

// signOutUser ends every web session and mobile token of a user. Sessions are
// account-wide, so this signs them out of all workspaces.
func (s *store) signOutUser(ctx context.Context, uid string) (int64, error) {
	a, err := s.db.Exec(ctx, `DELETE FROM sessions WHERE user_id=$1`, uid)
	if err != nil {
		return 0, err
	}
	b, err := s.db.Exec(ctx,
		`UPDATE mobile_tokens SET revoked_at=now(), updated_at=now() WHERE user_id=$1 AND revoked_at IS NULL`, uid)
	if err != nil {
		return 0, err
	}
	return a.RowsAffected() + b.RowsAffected(), nil
}

// ── sessions ──────────────────────────────────────────────────────────────

type Session struct {
	ID          string    `json:"id"`
	Kind        string    `json:"kind"` // web | mobile
	UserID      string    `json:"user_id"`
	Email       string    `json:"email"`
	DisplayName string    `json:"display_name"`
	Role        string    `json:"role"`
	UserAgent   string    `json:"user_agent"`
	DeviceLabel string    `json:"device_label"`
	IP          string    `json:"ip"`
	CreatedAt   time.Time `json:"created_at"`
	ExpiresAt   time.Time `json:"expires_at"`
	Current     bool      `json:"current"`
}

func (s *store) listSessions(ctx context.Context, tid, userFilter string) ([]Session, error) {
	rows, err := s.db.Query(ctx, `
		SELECT x.id, x.kind, x.user_id, u.email, u.display_name, m.role,
		       coalesce(x.user_agent,''), x.device_label, coalesce(x.ip,''), x.created_at, x.expires_at
		FROM (
		  SELECT id, 'web' AS kind, user_id, user_agent, '' AS device_label, ip, created_at, expires_at
		    FROM sessions WHERE expires_at > now()
		  UNION ALL
		  SELECT id, 'mobile', user_id, user_agent, device_label, ip, created_at, refresh_expires_at
		    FROM mobile_tokens WHERE revoked_at IS NULL AND refresh_expires_at > now()
		) x
		JOIN memberships m ON m.user_id = x.user_id AND m.tenant_id = $1 AND m.status IN ('active','suspended')
		JOIN users u ON u.id = x.user_id
		WHERE ($2 = '' OR x.user_id = $2)
		ORDER BY x.created_at DESC LIMIT 500`, tid, userFilter)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Session{}
	for rows.Next() {
		var x Session
		if err := rows.Scan(&x.ID, &x.Kind, &x.UserID, &x.Email, &x.DisplayName, &x.Role,
			&x.UserAgent, &x.DeviceLabel, &x.IP, &x.CreatedAt, &x.ExpiresAt); err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

// sessionOwner returns the user behind a web session or mobile token, provided
// that user belongs to the tenant.
func (s *store) sessionOwner(ctx context.Context, tid, sessionID string) (uid, kind, role string, err error) {
	err = s.db.QueryRow(ctx, `
		SELECT x.user_id, x.kind, m.role FROM (
		  SELECT user_id, 'web' AS kind FROM sessions WHERE id=$2
		  UNION ALL
		  SELECT user_id, 'mobile' FROM mobile_tokens WHERE id=$2 AND revoked_at IS NULL
		) x JOIN memberships m ON m.user_id = x.user_id AND m.tenant_id=$1 AND m.status IN ('active','suspended')
		LIMIT 1`, tid, sessionID).Scan(&uid, &kind, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", "", apperr.NotFound
	}
	return uid, kind, role, err
}

func (s *store) revokeSession(ctx context.Context, sessionID, kind string) error {
	if kind == "web" {
		_, err := s.db.Exec(ctx, `DELETE FROM sessions WHERE id=$1`, sessionID)
		return err
	}
	_, err := s.db.Exec(ctx,
		`UPDATE mobile_tokens SET revoked_at=now(), updated_at=now() WHERE id=$1 AND revoked_at IS NULL`, sessionID)
	return err
}

// ── audit log ─────────────────────────────────────────────────────────────

type AuditFilter struct {
	Action       string // exact, or prefix when it ends with '.' or '*'
	ActorID      string
	ResourceType string
	From, To     *time.Time
	Cursor       string // "<RFC3339Nano>|<id>" of the last row of the previous page
	Limit        int
}

type AuditEntry struct {
	ID           string          `json:"id"`
	Action       string          `json:"action"`
	ActorID      *string         `json:"actor_id"`
	ActorName    string          `json:"actor_name"`
	ActorEmail   string          `json:"actor_email"`
	ResourceType *string         `json:"resource_type"`
	ResourceID   *string         `json:"resource_id"`
	Metadata     json.RawMessage `json:"metadata"`
	IP           *string         `json:"ip"`
	CreatedAt    time.Time       `json:"created_at"`
}

func (s *store) auditLogs(ctx context.Context, tid string, f AuditFilter) ([]AuditEntry, string, error) {
	q := `SELECT a.id, a.action, a.actor_id, coalesce(u.display_name,''), coalesce(u.email::text,''),
	             a.resource_type, a.resource_id, a.metadata, a.ip, a.created_at
	      FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
	      WHERE a.tenant_id = $1`
	args := []any{tid}
	add := func(cond string, v any) {
		args = append(args, v)
		q += " AND " + strings.ReplaceAll(cond, "?", "$"+itoa(len(args)))
	}
	if a := strings.TrimSpace(f.Action); a != "" {
		if strings.HasSuffix(a, "*") || strings.HasSuffix(a, ".") {
			add("a.action LIKE ?", strings.TrimSuffix(a, "*")+"%")
		} else {
			add("a.action = ?", a)
		}
	}
	if f.ActorID != "" {
		add("a.actor_id = ?", f.ActorID)
	}
	if f.ResourceType != "" {
		add("a.resource_type = ?", f.ResourceType)
	}
	if f.From != nil {
		add("a.created_at >= ?", *f.From)
	}
	if f.To != nil {
		add("a.created_at < ?", *f.To)
	}
	if f.Cursor != "" {
		parts := strings.SplitN(f.Cursor, "|", 2)
		ts, err := time.Parse(time.RFC3339Nano, parts[0])
		if len(parts) != 2 || err != nil {
			return nil, "", apperr.BadRequest.WithFields(map[string]any{"cursor": "invalid"})
		}
		args = append(args, ts, parts[1])
		q += " AND (a.created_at, a.id) < ($" + itoa(len(args)-1) + ", $" + itoa(len(args)) + ")"
	}
	args = append(args, f.Limit+1)
	q += " ORDER BY a.created_at DESC, a.id DESC LIMIT $" + itoa(len(args))

	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()
	out := []AuditEntry{}
	for rows.Next() {
		var e AuditEntry
		var meta []byte
		if err := rows.Scan(&e.ID, &e.Action, &e.ActorID, &e.ActorName, &e.ActorEmail,
			&e.ResourceType, &e.ResourceID, &meta, &e.IP, &e.CreatedAt); err != nil {
			return nil, "", err
		}
		e.Metadata = meta
		out = append(out, e)
	}
	if err := rows.Err(); err != nil {
		return nil, "", err
	}
	next := ""
	if len(out) > f.Limit {
		out = out[:f.Limit]
		last := out[len(out)-1]
		next = last.CreatedAt.UTC().Format(time.RFC3339Nano) + "|" + last.ID
	}
	return out, next, nil
}

func itoa(n int) string { return strconv.Itoa(n) }
