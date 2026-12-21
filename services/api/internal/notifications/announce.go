package notifications

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/reqctx"
)

type Announcement struct {
	ID         string     `json:"id"`
	SenderID   string     `json:"sender_id"`
	SenderName string     `json:"sender_name"`
	Title      string     `json:"title"`
	Body       string     `json:"body"`
	Scope      string     `json:"scope"`
	DeptIDs    []string   `json:"dept_ids"`
	RequireAck bool       `json:"require_ack"`
	RemindedAt *time.Time `json:"reminded_at"`
	CreatedAt  time.Time  `json:"created_at"`
	Total      int        `json:"total"`
	ReadCount  int        `json:"read_count"`
	AckCount   int        `json:"ack_count"`
	MyReadAt   *time.Time `json:"my_read_at"`
	MyAckedAt  *time.Time `json:"my_acked_at"`
	Recipients []Receipt  `json:"recipients,omitempty"` // only for the sender and admins
	Mine       bool       `json:"mine"`
}

type Receipt struct {
	UserID  string     `json:"user_id"`
	Name    string     `json:"name"`
	ReadAt  *time.Time `json:"read_at"`
	AckedAt *time.Time `json:"acked_at"`
}

type AnnounceInput struct {
	Title      string   `json:"title" validate:"required,max=200"`
	Body       string   `json:"body" validate:"max=5000"`
	Scope      string   `json:"scope" validate:"required,oneof=company departments people"`
	DeptIDs    []string `json:"dept_ids"`
	UserIDs    []string `json:"user_ids"`
	RequireAck bool     `json:"require_ack"`
}

func isAdmin(ctx context.Context) bool {
	t, _ := reqctx.TenantFrom(ctx)
	return t.Role == "OWNER" || t.Role == "ADMIN"
}

// audience works out who receives an announcement and checks the sender may reach them:
// admins and HR anyone; department heads their own departments and people; others nobody.
func (s *Service) audience(ctx context.Context, in AnnounceInput) ([]string, error) {
	tid, uid, db := reqctx.TenantID(ctx), reqctx.UserID(ctx), s.store.db
	wide := isAdmin(ctx)
	if !wide {
		hr, err := orgtree.IsHR(ctx, db, tid, uid)
		if err != nil {
			return nil, err
		}
		wide = hr
	}
	var people []string
	var err error
	switch in.Scope {
	case "company":
		if !wide {
			return nil, apperr.Forbidden.WithFields(map[string]any{"scope": "only admins and HR announce to the whole company"})
		}
		people, err = activeMembers(ctx, s.store, tid)
	case "departments":
		if len(in.DeptIDs) == 0 {
			return nil, apperr.Validation.WithFields(map[string]any{"dept_ids": "required"})
		}
		for _, d := range in.DeptIDs {
			if wide {
				continue
			}
			ok, err := orgtree.LeadsDept(ctx, db, tid, uid, d)
			if err != nil {
				return nil, err
			}
			if !ok {
				return nil, apperr.Forbidden.WithFields(map[string]any{"dept_ids": "you do not lead this department"})
			}
		}
		people, err = orgtree.DepartmentUsers(ctx, db, tid, in.DeptIDs)
	case "people":
		if len(in.UserIDs) == 0 {
			return nil, apperr.Validation.WithFields(map[string]any{"user_ids": "required"})
		}
		allowed, err := activeMembers(ctx, s.store, tid)
		if err != nil {
			return nil, err
		}
		if !wide {
			if allowed, err = orgtree.ManagedUsers(ctx, db, tid, uid); err != nil {
				return nil, err
			}
		}
		for _, u := range in.UserIDs {
			if !slices.Contains(allowed, u) {
				return nil, apperr.Forbidden.WithFields(map[string]any{"user_ids": "outside the people you may reach"})
			}
		}
		people = in.UserIDs
	}
	if err != nil {
		return nil, err
	}
	out := []string{}
	for _, p := range people {
		if p != uid && !slices.Contains(out, p) {
			out = append(out, p)
		}
	}
	if len(out) == 0 {
		return nil, apperr.Validation.WithFields(map[string]any{"scope": "nobody to send to"})
	}
	return out, nil
}

func activeMembers(ctx context.Context, st *store, tenantID string) ([]string, error) {
	rows, err := st.db.Query(ctx, `SELECT user_id FROM memberships WHERE tenant_id = $1 AND status = 'active'`, tenantID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func (s *Service) Announce(ctx context.Context, in AnnounceInput) (Announcement, error) {
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" {
		return Announcement{}, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	people, err := s.audience(ctx, in)
	if err != nil {
		return Announcement{}, wrapErr(err)
	}
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	if in.Scope != "departments" {
		in.DeptIDs = []string{}
	}
	a := Announcement{ID: id.Prefixed("ann"), Title: in.Title, Body: strings.TrimSpace(in.Body), Scope: in.Scope, DeptIDs: in.DeptIDs, RequireAck: in.RequireAck}
	tx, err := s.store.db.Begin(ctx)
	if err != nil {
		return Announcement{}, wrapErr(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `INSERT INTO announcements (id, tenant_id, sender_id, title, body, scope, dept_ids, require_ack)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, a.ID, tid, uid, a.Title, a.Body, a.Scope, a.DeptIDs, a.RequireAck); err != nil {
		return Announcement{}, wrapErr(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO announcement_recipients (announcement_id, tenant_id, user_id)
		SELECT $1, $2, unnest($3::text[])`, a.ID, tid, people); err != nil {
		return Announcement{}, wrapErr(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Announcement{}, wrapErr(err)
	}
	title := a.Title
	if a.RequireAck {
		title = "Cần xác nhận: " + title
	}
	_ = s.Notify(ctx, Note{TenantID: tid, UserIDs: people, Key: "ann:" + a.ID, Type: "announcement", Title: title,
		Body: short(a.Body), ResourceType: "announcement", ResourceID: a.ID, Data: map[string]any{"urgent": a.RequireAck}})
	return s.Announcement(ctx, a.ID)
}

func short(s string) string {
	r := []rune(s)
	if len(r) > 200 {
		return string(r[:200]) + "…"
	}
	return s
}

func wrapErr(err error) error {
	var ae *apperr.Error
	if err == nil || errors.As(err, &ae) {
		return err
	}
	return apperr.Internal.WithCause(err)
}

const annCols = `
	SELECT a.id, a.sender_id, u.display_name, a.title, a.body, a.scope, a.dept_ids, a.require_ack, a.reminded_at, a.created_at,
	       (SELECT count(*) FROM announcement_recipients x WHERE x.announcement_id = a.id),
	       (SELECT count(*) FROM announcement_recipients x WHERE x.announcement_id = a.id AND x.read_at IS NOT NULL),
	       (SELECT count(*) FROM announcement_recipients x WHERE x.announcement_id = a.id AND x.acked_at IS NOT NULL),
	       me.read_at, me.acked_at
	FROM announcements a
	JOIN users u ON u.id = a.sender_id
	LEFT JOIN announcement_recipients me ON me.announcement_id = a.id AND me.user_id = $2
	WHERE a.tenant_id = $1 `

func scanAnn(row pgx.Row) (Announcement, error) {
	var a Announcement
	err := row.Scan(&a.ID, &a.SenderID, &a.SenderName, &a.Title, &a.Body, &a.Scope, &a.DeptIDs, &a.RequireAck, &a.RemindedAt,
		&a.CreatedAt, &a.Total, &a.ReadCount, &a.AckCount, &a.MyReadAt, &a.MyAckedAt)
	return a, err
}

// Announcements lists what the caller received (box "inbox") or sent ("sent").
func (s *Service) Announcements(ctx context.Context, box string) ([]Announcement, error) {
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	where := `AND me.user_id IS NOT NULL`
	if box == "sent" {
		where = `AND a.sender_id = $2`
	}
	rows, err := s.store.db.Query(ctx, annCols+where+` ORDER BY a.created_at DESC LIMIT 100`, tid, uid)
	if err != nil {
		return nil, wrapErr(err)
	}
	defer rows.Close()
	out := []Announcement{}
	for rows.Next() {
		a, err := scanAnn(rows)
		if err != nil {
			return nil, wrapErr(err)
		}
		a.Mine = a.SenderID == uid
		out = append(out, a)
	}
	return out, wrapErr(rows.Err())
}

// Announcement opens one announcement. Opening it counts as read for a recipient; the sender
// and admins also get the list of who has and has not read it.
func (s *Service) Announcement(ctx context.Context, annID string) (Announcement, error) {
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	_, _ = s.store.db.Exec(ctx, `UPDATE announcement_recipients SET read_at = now()
		WHERE announcement_id = $1 AND tenant_id = $2 AND user_id = $3 AND read_at IS NULL`, annID, tid, uid)
	_, _ = s.store.db.Exec(ctx, `UPDATE notifications SET read_at = COALESCE(read_at, now())
		WHERE tenant_id = $1 AND user_id = $2 AND resource_type = 'announcement' AND resource_id = $3`, tid, uid, annID)
	a, err := scanAnn(s.store.db.QueryRow(ctx, annCols+`AND a.id = $3`, tid, uid, annID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Announcement{}, apperr.NotFound
	}
	if err != nil {
		return Announcement{}, wrapErr(err)
	}
	a.Mine = a.SenderID == uid
	if !a.Mine && a.MyReadAt == nil && !isAdmin(ctx) {
		return Announcement{}, apperr.NotFound // neither sent to nor by the caller
	}
	if a.Mine || isAdmin(ctx) {
		rows, err := s.store.db.Query(ctx, `
			SELECT r.user_id, u.display_name, r.read_at, r.acked_at FROM announcement_recipients r
			JOIN users u ON u.id = r.user_id WHERE r.announcement_id = $1 AND r.tenant_id = $2
			ORDER BY r.acked_at NULLS FIRST, r.read_at NULLS FIRST, u.display_name`, annID, tid)
		if err != nil {
			return Announcement{}, wrapErr(err)
		}
		a.Recipients, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Receipt])
		if err != nil {
			return Announcement{}, wrapErr(err)
		}
	}
	return a, nil
}

// Ack records "I have read this" and clears the bell entry.
func (s *Service) Ack(ctx context.Context, annID string) error {
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	tag, err := s.store.db.Exec(ctx, `UPDATE announcement_recipients SET acked_at = COALESCE(acked_at, now()), read_at = COALESCE(read_at, now())
		WHERE announcement_id = $1 AND tenant_id = $2 AND user_id = $3`, annID, tid, uid)
	if err != nil {
		return wrapErr(err)
	}
	if tag.RowsAffected() == 0 {
		return apperr.NotFound
	}
	_, _ = s.store.db.Exec(ctx, `UPDATE notifications SET read_at = COALESCE(read_at, now())
		WHERE tenant_id = $1 AND user_id = $2 AND resource_type = 'announcement' AND resource_id = $3`, tid, uid, annID)
	return nil
}

// Remind nudges, once, everyone who has not confirmed (or, without confirmation, not read).
func (s *Service) Remind(ctx context.Context, annID string) (int, error) {
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	var title string
	var ack bool
	err := s.store.db.QueryRow(ctx, `UPDATE announcements SET reminded_at = now()
		WHERE id = $1 AND tenant_id = $2 AND sender_id = $3 AND reminded_at IS NULL RETURNING title, require_ack`,
		annID, tid, uid).Scan(&title, &ack)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, apperr.Conflict.WithFields(map[string]any{"reminded": "only the sender, and only once"})
	}
	if err != nil {
		return 0, wrapErr(err)
	}
	col := "read_at"
	if ack {
		col = "acked_at"
	}
	rows, err := s.store.db.Query(ctx, `SELECT user_id FROM announcement_recipients WHERE announcement_id = $1 AND tenant_id = $2 AND `+col+` IS NULL`, annID, tid)
	if err != nil {
		return 0, wrapErr(err)
	}
	people, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return 0, wrapErr(err)
	}
	_ = s.Notify(ctx, Note{TenantID: tid, UserIDs: people, Key: "ann-remind:" + annID, Type: "announcement", Title: "Nhắc lại: " + title,
		Body: "Bạn chưa đọc thông báo này.", ResourceType: "announcement", ResourceID: annID, Data: map[string]any{"urgent": ack}})
	return len(people), nil
}
