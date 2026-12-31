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

	ListenOnly, ShareHostOnly, WaitingRoom, Locked bool
}

const meetingCols = `id, tenant_id, created_by, title, room_name, status, created_at, ended_at, listen_only, share_host_only, waiting_room, locked`

func (m *Meeting) fields() []any {
	return []any{&m.ID, &m.TenantID, &m.CreatedBy, &m.Title, &m.RoomName, &m.Status, &m.CreatedAt, &m.EndedAt,
		&m.ListenOnly, &m.ShareHostOnly, &m.WaitingRoom, &m.Locked}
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
		`SELECT `+meetingCols+` FROM meetings m WHERE tenant_id = $1 AND `+mayJoinSQL("$2")+` ORDER BY created_at DESC`, tenantID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Meeting
	for rows.Next() {
		var m Meeting
		if err := rows.Scan(m.fields()...); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *store) byID(ctx context.Context, tenantID, meetingID string) (Meeting, error) {
	var m Meeting
	err := s.db.QueryRow(ctx,
		`SELECT `+meetingCols+` FROM meetings WHERE id = $1 AND tenant_id = $2`, meetingID, tenantID).
		Scan(m.fields()...)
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

// person is one member as seen by a meeting; the zero value is someone with nothing special.
type person struct {
	Name     string
	Role     string // workspace role
	Cohost   bool
	MaySpeak bool
	Door     string // "" | waiting | admitted | removed
	Hand     bool
}

// people loads these members, plus everyone who waits at the door or was removed. A person who
// has not knocked for 20 seconds closed the waiting screen.
func (s *store) people(ctx context.Context, m Meeting, ids []string) (map[string]person, error) {
	rows, err := s.db.Query(ctx, `
		SELECT u.id, COALESCE(u.display_name, ''), ms.role, COALESCE(p.cohost, false), COALESCE(p.may_speak, false),
			CASE WHEN p.door = 'waiting' AND p.asked_at < now() - interval '20 seconds' THEN '' ELSE COALESCE(p.door, '') END,
			p.hand_at IS NOT NULL
		FROM memberships ms JOIN users u ON u.id = ms.user_id
		LEFT JOIN meeting_people p ON p.meeting_id = $2 AND p.user_id = ms.user_id
		WHERE ms.tenant_id = $1 AND ms.status = 'active' AND (ms.user_id = ANY($3) OR p.door IN ('waiting', 'removed'))`, m.TenantID, m.ID, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]person{}
	for rows.Next() {
		var id string
		var p person
		if err := rows.Scan(&id, &p.Name, &p.Role, &p.Cohost, &p.MaySpeak, &p.Door, &p.Hand); err != nil {
			return nil, err
		}
		out[id] = p
	}
	return out, rows.Err()
}

func (s *store) setDoor(ctx context.Context, m Meeting, userID, door string) error {
	_, err := s.db.Exec(ctx, `INSERT INTO meeting_people (meeting_id, user_id, tenant_id, door, asked_at) VALUES ($1,$2,$3,$4,now())
		ON CONFLICT (meeting_id, user_id) DO UPDATE SET door = $4, asked_at = now(), hand_at = NULL`, m.ID, userID, m.TenantID, door)
	return err
}

func (s *store) setSpeak(ctx context.Context, m Meeting, userID string, on bool) error {
	_, err := s.db.Exec(ctx, `INSERT INTO meeting_people (meeting_id, user_id, tenant_id, may_speak) VALUES ($1,$2,$3,$4)
		ON CONFLICT (meeting_id, user_id) DO UPDATE SET may_speak = $4, hand_at = NULL`, m.ID, userID, m.TenantID, on)
	return err
}

func (s *store) setCohost(ctx context.Context, m Meeting, userID string, on bool) error {
	_, err := s.db.Exec(ctx, `INSERT INTO meeting_people (meeting_id, user_id, tenant_id, cohost) VALUES ($1,$2,$3,$4)
		ON CONFLICT (meeting_id, user_id) DO UPDATE SET cohost = $4, hand_at = NULL`, m.ID, userID, m.TenantID, on)
	return err
}

// setHand keeps the time of the first raise, so hands stay in order.
func (s *store) setHand(ctx context.Context, m Meeting, userID string, up bool) error {
	_, err := s.db.Exec(ctx, `UPDATE meeting_people SET hand_at = CASE WHEN $3 THEN COALESCE(hand_at, now()) END
		WHERE meeting_id = $1 AND user_id = $2 AND door = 'admitted'`, m.ID, userID, up)
	return err
}

func (s *store) setRules(ctx context.Context, m Meeting, in Settings) error {
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if in.ListenOnly != nil && *in.ListenOnly && !m.ListenOnly { // everyone starts quiet
			if _, err := tx.Exec(ctx, `UPDATE meeting_people SET may_speak = false WHERE meeting_id = $1`, m.ID); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `UPDATE meetings SET listen_only = COALESCE($3, listen_only), share_host_only = COALESCE($4, share_host_only),
			waiting_room = COALESCE($5, waiting_room), locked = COALESCE($6, locked) WHERE tenant_id = $1 AND id = $2`,
			m.TenantID, m.ID, in.ListenOnly, in.ShareHostOnly, in.WaitingRoom, in.Locked)
		return err
	})
}

// freshen clears what belonged to the last session. Co-hosts stay, and so does whoever is knocking now.
func (s *store) freshen(ctx context.Context, m Meeting) error {
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE meetings SET locked = false WHERE id = $1 AND locked`, m.ID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE meeting_people SET may_speak = false, hand_at = NULL, door = ''
			WHERE meeting_id = $1 AND NOT (door = 'waiting' AND asked_at > now() - interval '20 seconds')
			  AND (may_speak OR hand_at IS NOT NULL OR door <> '')`, m.ID)
		return err
	})
}

// labelSQL is the name others see in the room, "Name · Department", for user u of tenant $1.
const labelSQL = `COALESCE(u.display_name, '') || COALESCE((SELECT ' · ' || d.name FROM department_members dm
	JOIN departments d ON d.id = dm.department_id
	WHERE dm.tenant_id = $1 AND dm.user_id = u.id ORDER BY dm.role = 'MEMBER', d.name LIMIT 1), '')`

func (s *store) label(ctx context.Context, tenantID, userID string) (string, error) {
	var name string
	err := s.db.QueryRow(ctx, `SELECT `+labelSQL+` FROM users u WHERE u.id = $2`, tenantID, userID).Scan(&name)
	return name, err
}
