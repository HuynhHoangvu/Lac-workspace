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

func (s *store) list(ctx context.Context, tenantID string) ([]Meeting, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, tenant_id, created_by, title, room_name, status, created_at, ended_at
		 FROM meetings WHERE tenant_id = $1 ORDER BY created_at DESC`, tenantID)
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
