package attendance

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/lark-platform/api/shared/apperr"
)

type store struct{ db dbtx }

// dbtx is satisfied by both *pgxpool.Pool and pgx.Tx, so the same queries run in or out of a transaction.
type dbtx interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func (s *store) with(tx pgx.Tx) *store { return &store{db: tx} }

type Zone struct {
	ID       string
	TenantID string
	Name     string
	Lat, Lng float64
	RadiusM  int
	Active   bool
}

type Record struct {
	ID          string
	TenantID    string
	UserID      string
	UserName    string
	Kind        string
	At          time.Time
	Lat, Lng    float64
	AccuracyM   float64
	ZoneID      *string
	ZoneName    string
	DistanceM   *float64
	InsideZone  bool
	PhotoFileID *string
	Reason      string
	Status      string
	ReviewNote  string
	Source      string // tap, auto (on app open) or qr
	QRSlot      *int64
}

const recCols = `r.id, r.tenant_id, r.user_id, u.display_name, r.kind, r.at, r.lat, r.lng, r.accuracy_m,
	r.zone_id, COALESCE(z.name, ''), r.distance_m, r.inside_zone, r.photo_file_id, r.reason, r.status, r.review_note, r.source`
const recFrom = ` FROM attendance_records r JOIN users u ON u.id = r.user_id LEFT JOIN attendance_zones z ON z.id = r.zone_id `

func scanRec(row pgx.Row) (Record, error) {
	var r Record
	err := row.Scan(&r.ID, &r.TenantID, &r.UserID, &r.UserName, &r.Kind, &r.At, &r.Lat, &r.Lng, &r.AccuracyM,
		&r.ZoneID, &r.ZoneName, &r.DistanceM, &r.InsideZone, &r.PhotoFileID, &r.Reason, &r.Status, &r.ReviewNote, &r.Source)
	return r, err
}

func (s *store) zones(ctx context.Context, tenantID string) ([]Zone, error) {
	rows, err := s.db.Query(ctx, `SELECT id, tenant_id, name, lat, lng, radius_m, active
		FROM attendance_zones WHERE tenant_id=$1 ORDER BY created_at`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Zone{}
	for rows.Next() {
		var z Zone
		if err := rows.Scan(&z.ID, &z.TenantID, &z.Name, &z.Lat, &z.Lng, &z.RadiusM, &z.Active); err != nil {
			return nil, err
		}
		out = append(out, z)
	}
	return out, rows.Err()
}

func (s *store) insertZone(ctx context.Context, z Zone) error {
	_, err := s.db.Exec(ctx, `INSERT INTO attendance_zones (id, tenant_id, name, lat, lng, radius_m, active)
		VALUES ($1,$2,$3,$4,$5,$6,$7)`, z.ID, z.TenantID, z.Name, z.Lat, z.Lng, z.RadiusM, z.Active)
	return err
}

func (s *store) updateZone(ctx context.Context, z Zone) error {
	tag, err := s.db.Exec(ctx, `UPDATE attendance_zones SET name=$3, lat=$4, lng=$5, radius_m=$6, active=$7
		WHERE id=$1 AND tenant_id=$2`, z.ID, z.TenantID, z.Name, z.Lat, z.Lng, z.RadiusM, z.Active)
	if err == nil && tag.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return err
}

func (s *store) deleteZone(ctx context.Context, tenantID, id string) error {
	tag, err := s.db.Exec(ctx, `DELETE FROM attendance_zones WHERE id=$1 AND tenant_id=$2`, id, tenantID)
	if err == nil && tag.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return err
}

func (s *store) insertRecord(ctx context.Context, r Record) error {
	_, err := s.db.Exec(ctx, `INSERT INTO attendance_records
		(id, tenant_id, user_id, kind, at, lat, lng, accuracy_m, zone_id, distance_m, inside_zone, photo_file_id, reason, status, source, qr_slot)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
		r.ID, r.TenantID, r.UserID, r.Kind, r.At, r.Lat, r.Lng, r.AccuracyM, r.ZoneID, r.DistanceM,
		r.InsideZone, r.PhotoFileID, r.Reason, r.Status, r.Source, r.QRSlot)
	return err
}

func (s *store) byID(ctx context.Context, tenantID, id string) (Record, error) {
	r, err := scanRec(s.db.QueryRow(ctx, `SELECT `+recCols+recFrom+`WHERE r.id=$1 AND r.tenant_id=$2`, id, tenantID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Record{}, apperr.NotFound
	}
	return r, err
}

func (s *store) records(ctx context.Context, tenantID, userID string, from, to time.Time) ([]Record, error) {
	rows, err := s.db.Query(ctx, `SELECT `+recCols+recFrom+`
		WHERE r.tenant_id=$1 AND r.user_id=$2 AND r.at >= $3 AND r.at < $4 ORDER BY r.at`, tenantID, userID, from, to)
	if err != nil {
		return nil, err
	}
	return collect(rows)
}

func (s *store) pending(ctx context.Context, tenantID string) ([]Record, error) {
	rows, err := s.db.Query(ctx, `SELECT `+recCols+recFrom+`
		WHERE r.tenant_id=$1 AND r.status='pending' ORDER BY r.at DESC LIMIT 200`, tenantID)
	if err != nil {
		return nil, err
	}
	return collect(rows)
}

type EmployeeSummary struct {
	UserID      string `json:"user_id"`
	UserName    string `json:"user_name"`
	DaysWorked  int    `json:"days_worked"`
	OutsideZone int    `json:"outside_zone"`
	Pending     int    `json:"pending"`
	Rejected    int    `json:"rejected"`
}

func (s *store) employeeSummaries(ctx context.Context, tenantID string, from, to time.Time) ([]EmployeeSummary, error) {
	rows, err := s.db.Query(ctx, `
		SELECT r.user_id, COALESCE(NULLIF(u.display_name, ''), r.user_id) AS user_name,
		       COUNT(DISTINCT (r.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS days_worked,
		       COUNT(*) FILTER (WHERE NOT r.inside_zone) AS outside_zone,
		       COUNT(*) FILTER (WHERE r.status = 'pending') AS pending,
		       COUNT(*) FILTER (WHERE r.status = 'rejected') AS rejected
		FROM attendance_records r
		JOIN users u ON u.id = r.user_id
		WHERE r.tenant_id = $1 AND r.at >= $2 AND r.at < $3
		GROUP BY r.user_id, u.display_name
		ORDER BY days_worked DESC, user_name ASC
	`, tenantID, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []EmployeeSummary
	for rows.Next() {
		var e EmployeeSummary
		if err := rows.Scan(&e.UserID, &e.UserName, &e.DaysWorked, &e.OutsideZone, &e.Pending, &e.Rejected); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func collect(rows pgx.Rows) ([]Record, error) {
	defer rows.Close()
	out := []Record{}
	for rows.Next() {
		r, err := scanRec(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *store) review(ctx context.Context, tenantID, id, reviewer, status, note string) error {
	tag, err := s.db.Exec(ctx, `UPDATE attendance_records SET status=$3, reviewed_by=$4, reviewed_at=now(), review_note=$5
		WHERE id=$1 AND tenant_id=$2 AND status='pending'`, id, tenantID, status, reviewer, note)
	if err == nil && tag.RowsAffected() == 0 {
		return apperr.Conflict
	}
	return err
}

func (s *store) managers(ctx context.Context, tenantID string) ([]string, error) {
	rows, err := s.db.Query(ctx, `SELECT user_id FROM memberships WHERE tenant_id=$1 AND status='active' AND role IN ('OWNER','ADMIN')`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

type dueClock struct {
	TenantID, UserID string
	Kind             string // what they still have to do: in or out
	Shift            string
	StartMin         int
	Chat             bool // the workspace uses Messenger, where the assistant can clock them
}

// dueClocks finds who should clock now: "in" from 10 minutes before their shift until it ends,
// on a workday without holiday or approved leave; "out" once the shift is over (18:30 without a
// shift). Without a shift nobody is told to come in. Empty tenant and user mean everyone.
func (s *store) dueClocks(ctx context.Context, tenantID, userID string, now time.Time) ([]dueClock, error) {
	from := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	rows, err := s.db.Query(ctx, `
		SELECT m.tenant_id, m.user_id, CASE WHEN r.kind IS NULL THEN 'in' ELSE 'out' END,
		       COALESCE(sh.name, ''), COALESCE(sh.start_min, 0), COALESCE((ts.products->>'chat')::boolean, true)
		FROM memberships m
		LEFT JOIN tenant_settings ts ON ts.tenant_id = m.tenant_id
		LEFT JOIN LATERAL (SELECT s.name, s.start_min, s.end_min, s.weekdays FROM attendance_shifts s
			WHERE s.tenant_id = m.tenant_id AND (s.dept_id IS NULL OR s.dept_id IN
				(SELECT department_id FROM department_members WHERE tenant_id = m.tenant_id AND user_id = m.user_id))
			ORDER BY s.dept_id NULLS LAST, s.name LIMIT 1) sh ON true
		LEFT JOIN LATERAL (SELECT kind FROM attendance_records
			WHERE tenant_id = m.tenant_id AND user_id = m.user_id AND at >= $3 AND at < $4
			ORDER BY at DESC LIMIT 1) r ON true
		WHERE ($1 = '' OR m.tenant_id = $1) AND ($2 = '' OR m.user_id = $2)
		  AND m.status = 'active' AND m.role <> 'GUEST'
		  AND COALESCE((ts.products->>'attendance')::boolean, true)
		  AND ((r.kind = 'in' AND $5::int >= COALESCE(sh.end_min, 1110))
		    OR (r.kind IS NULL AND $6::int = ANY(sh.weekdays) AND $5::int >= sh.start_min - 10 AND $5::int < sh.end_min
		        AND NOT EXISTS (SELECT 1 FROM attendance_holidays h WHERE h.tenant_id = m.tenant_id AND h.day = $7::text::date)
		        AND NOT EXISTS (SELECT 1 FROM approval_requests q JOIN approval_definitions d ON d.id = q.definition_id
		            WHERE q.tenant_id = m.tenant_id AND q.applicant_id = m.user_id AND q.status = 'approved' AND d.kind = 'leave'
		              AND q.form_data->>'start_date' <= $7::text AND q.form_data->>'end_date' >= $7::text)))`,
		tenantID, userID, from, from.AddDate(0, 0, 1), now.Hour()*60+now.Minute(), int(now.Weekday()), from.Format("2006-01-02"))
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[dueClock])
}
