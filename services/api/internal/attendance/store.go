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

type openShift struct{ TenantID, UserID string }

// openShifts returns users whose latest record in [from,to) is a clock-in.
func (s *store) openShifts(ctx context.Context, from, to time.Time) ([]openShift, error) {
	rows, err := s.db.Query(ctx, `
		SELECT tenant_id, user_id FROM (
			SELECT DISTINCT ON (tenant_id, user_id) tenant_id, user_id, kind
			FROM attendance_records WHERE at >= $1 AND at < $2
			ORDER BY tenant_id, user_id, at DESC) t
		WHERE kind = 'in'`, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []openShift
	for rows.Next() {
		var o openShift
		if err := rows.Scan(&o.TenantID, &o.UserID); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}
