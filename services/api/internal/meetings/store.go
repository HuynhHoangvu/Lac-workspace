package meetings

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

type store struct{ db *pgxpool.Pool }

type Meeting struct {
	ID        string
	TenantID  string
	CreatedBy string
	Title     string
	RoomName  string
	Status    string // SCHEDULED | ACTIVE | ENDED
	CreatedAt time.Time
	EndedAt   *time.Time
}

func (s *store) create(ctx context.Context, m Meeting) (Meeting, error) {
	m.ID = id.New()
	m.RoomName = m.ID
	err := s.db.QueryRow(ctx,
		`INSERT INTO meetings (id, tenant_id, created_by, title, room_name, status)
		 VALUES ($1,$2,$3,$4,$5,$6) RETURNING created_at`,
		m.ID, m.TenantID, m.CreatedBy, m.Title, m.RoomName, m.Status).Scan(&m.CreatedAt)
	if err != nil {
		return Meeting{}, err
	}
	return m, nil
}

// mayJoinSQL: the caller (parameter u) started the meeting, is invited to a calendar event that uses it,
// or that event is open to the whole company.
func mayJoinSQL(u string) string {
	return `(m.created_by = ` + u + ` OR EXISTS (
	SELECT 1 FROM calendar_events e WHERE e.tenant_id = m.tenant_id AND e.meeting_id = m.id
	  AND (e.company_wide OR EXISTS (SELECT 1 FROM calendar_attendees a WHERE a.event_id = e.id AND a.user_id = ` + u + `))))`
}

// list returns the meetings the user may join.
func (s *store) list(ctx context.Context, tenantID, userID string) ([]Meeting, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, tenant_id, created_by, title, room_name, status, created_at, ended_at
		 FROM meetings m WHERE tenant_id = $1 AND `+mayJoinSQL("$2")+` ORDER BY created_at DESC`, tenantID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Meeting
	for rows.Next() {
		var m Meeting
		if err := rows.Scan(&m.ID, &m.TenantID, &m.CreatedBy, &m.Title, &m.RoomName, &m.Status, &m.CreatedAt, &m.EndedAt); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *store) byID(ctx context.Context, tenantID, meetingID string) (Meeting, error) {
	var m Meeting
	err := s.db.QueryRow(ctx,
		`SELECT id, tenant_id, created_by, title, room_name, status, created_at, ended_at
		 FROM meetings WHERE id = $1 AND tenant_id = $2`, meetingID, tenantID).
		Scan(&m.ID, &m.TenantID, &m.CreatedBy, &m.Title, &m.RoomName, &m.Status, &m.CreatedAt, &m.EndedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Meeting{}, apperr.NotFound
	}
	return m, err
}

func (s *store) mayJoin(ctx context.Context, tenantID, meetingID, userID string) (bool, error) {
	var ok bool
	err := s.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM meetings m WHERE m.tenant_id = $1 AND m.id = $2 AND `+mayJoinSQL("$3")+`)`,
		tenantID, meetingID, userID).Scan(&ok)
	return ok, err
}

// label is the name others see in the room: "Name · Department".
func (s *store) label(ctx context.Context, tenantID, userID string) (string, error) {
	var name, dept string
	err := s.db.QueryRow(ctx, `
		SELECT COALESCE(u.display_name, ''), COALESCE((SELECT d.name FROM department_members dm
			JOIN departments d ON d.id = dm.department_id
			WHERE dm.tenant_id = $1 AND dm.user_id = u.id ORDER BY dm.role = 'MEMBER', d.name LIMIT 1), '')
		FROM users u WHERE u.id = $2`, tenantID, userID).Scan(&name, &dept)
	if dept != "" {
		name += " · " + dept
	}
	return name, err
}
