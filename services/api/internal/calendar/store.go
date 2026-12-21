package calendar

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
)

type store struct{ db *pgxpool.Pool }

type Event struct {
	ID          string
	TenantID    string
	OrganizerID string
	Title       string
	Description string
	Location    string
	StartAt     time.Time
	EndAt       time.Time
	AllDay      bool
	Timezone    string
	Recurrence  *Recurrence
	Exdates     []time.Time
	Visibility  string
	MeetingID   *string
	Reminders   []int32
	CreatedAt   time.Time
	UpdatedAt   time.Time
	CompanyWide bool
	RoomID      string // confirmed room booking tied to the event, if any
	RoomName    string
}

type Attendee struct {
	UserID      string
	DisplayName string
	Email       string
	RSVP        string
	IsOrganizer bool
}

// eventRow is an event plus one attendee's view of it (the caller, or the
// busy user in free/busy queries).
type eventRow struct {
	Event
	UserID string
	RSVP   string
}

const eventCols = `e.id, e.tenant_id, e.organizer_id, e.title, e.description, e.location, e.start_at, e.end_at,
	e.all_day, e.timezone, e.recurrence, e.exdates, e.visibility, e.meeting_id, e.reminders, e.created_at, e.updated_at, e.company_wide,
	COALESCE((SELECT b.room_id FROM room_bookings b WHERE b.event_id = e.id AND b.status = 'confirmed'), ''),
	COALESCE((SELECT r.name FROM room_bookings b JOIN meeting_rooms r ON r.id = b.room_id
		WHERE b.event_id = e.id AND b.status = 'confirmed'), '')`

func scanEvent(row pgx.Row, extra ...any) (Event, error) {
	var e Event
	dst := append([]any{&e.ID, &e.TenantID, &e.OrganizerID, &e.Title, &e.Description, &e.Location, &e.StartAt, &e.EndAt,
		&e.AllDay, &e.Timezone, &e.Recurrence, &e.Exdates, &e.Visibility, &e.MeetingID, &e.Reminders, &e.CreatedAt, &e.UpdatedAt,
		&e.CompanyWide, &e.RoomID, &e.RoomName}, extra...)
	err := row.Scan(dst...)
	return e, err
}

func (s *store) insert(ctx context.Context, e Event, invitees []string, roomID string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `
		INSERT INTO calendar_events (id, tenant_id, organizer_id, title, description, location, start_at, end_at,
			all_day, timezone, recurrence, visibility, meeting_id, reminders, company_wide)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
		e.ID, e.TenantID, e.OrganizerID, e.Title, e.Description, e.Location, e.StartAt, e.EndAt,
		e.AllDay, e.Timezone, e.Recurrence, e.Visibility, e.MeetingID, e.Reminders, e.CompanyWide); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO calendar_attendees (event_id, user_id, tenant_id, rsvp, is_organizer)
		VALUES ($1,$2,$3,'accepted',true)`, e.ID, e.OrganizerID, e.TenantID); err != nil {
		return err
	}
	if err := addAttendees(ctx, tx, e.ID, e.TenantID, invitees); err != nil {
		return err
	}
	if err := bookRoom(ctx, tx, e, roomID, len(invitees)+1); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// bookRoom ties the event's room booking to the event's current time: the old booking goes, a
// new one is made, so moving the event moves the room and the no-overlap constraint still holds.
func bookRoom(ctx context.Context, tx pgx.Tx, e Event, roomID string, people int) error {
	if _, err := tx.Exec(ctx, `DELETE FROM room_bookings WHERE event_id = $1`, e.ID); err != nil {
		return err
	}
	if roomID == "" {
		return nil
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO room_bookings (tenant_id, room_id, user_id, user_name, title, start_time, end_time, attendee_count, event_id)
		SELECT $1, r.id, u.id, COALESCE(u.display_name, ''), $4, $5, $6, $7, $8
		FROM meeting_rooms r, users u
		WHERE r.id = $2 AND r.tenant_id = $1 AND r.status = 'available' AND u.id = $3`,
		e.TenantID, roomID, e.OrganizerID, e.Title, e.StartAt, e.EndAt, people, e.ID)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23P01" {
		return apperr.Conflict.WithMessage("Phòng họp đã có người đặt trong giờ này")
	}
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return apperr.Validation.WithFields(map[string]any{"room_id": "no such room, or it is not available"})
	}
	return nil
}

func addAttendees(ctx context.Context, tx pgx.Tx, eventID, tenantID string, users []string) error {
	for _, uid := range users {
		if _, err := tx.Exec(ctx, `
			INSERT INTO calendar_attendees (event_id, user_id, tenant_id) VALUES ($1,$2,$3)
			ON CONFLICT DO NOTHING`, eventID, uid, tenantID); err != nil {
			return err
		}
	}
	return nil
}

// update replaces the editable fields and the invitee set; returns the users
// that were newly added.
func (s *store) update(ctx context.Context, e Event, invitees []string, roomID string) (added []string, err error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `
		UPDATE calendar_events SET title=$3, description=$4, location=$5, start_at=$6, end_at=$7, all_day=$8,
			timezone=$9, recurrence=$10, exdates=$11, visibility=$12, meeting_id=$13, reminders=$14, company_wide=$15, updated_at=now()
		WHERE id=$1 AND tenant_id=$2`,
		e.ID, e.TenantID, e.Title, e.Description, e.Location, e.StartAt, e.EndAt, e.AllDay,
		e.Timezone, e.Recurrence, e.Exdates, e.Visibility, e.MeetingID, e.Reminders, e.CompanyWide); err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, `
		SELECT u FROM unnest($2::text[]) AS u
		WHERE NOT EXISTS (SELECT 1 FROM calendar_attendees a WHERE a.event_id=$1 AND a.user_id=u)`, e.ID, invitees)
	if err != nil {
		return nil, err
	}
	added, err = pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `
		DELETE FROM calendar_attendees
		WHERE event_id=$1 AND is_organizer=false AND NOT (user_id = ANY($2::text[]))`, e.ID, invitees); err != nil {
		return nil, err
	}
	if err := addAttendees(ctx, tx, e.ID, e.TenantID, added); err != nil {
		return nil, err
	}
	if err := bookRoom(ctx, tx, e, roomID, len(invitees)+1); err != nil {
		return nil, err
	}
	return added, tx.Commit(ctx)
}

func (s *store) byID(ctx context.Context, tid, id string) (Event, error) {
	e, err := scanEvent(s.db.QueryRow(ctx, `SELECT `+eventCols+` FROM calendar_events e WHERE e.id=$1 AND e.tenant_id=$2`, id, tid))
	if errors.Is(err, pgx.ErrNoRows) {
		return Event{}, apperr.NotFound
	}
	return e, err
}

func (s *store) byMeeting(ctx context.Context, tid, meetingID string) ([]Event, error) {
	rows, err := s.db.Query(ctx, `SELECT `+eventCols+` FROM calendar_events e WHERE e.tenant_id=$1 AND e.meeting_id=$2`, tid, meetingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Event{}
	for rows.Next() {
		e, err := scanEvent(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func (s *store) attendees(ctx context.Context, eventID string) ([]Attendee, error) {
	rows, err := s.db.Query(ctx, `
		SELECT a.user_id, u.display_name, u.email::text, a.rsvp, a.is_organizer
		FROM calendar_attendees a JOIN users u ON u.id = a.user_id
		WHERE a.event_id=$1 ORDER BY a.is_organizer DESC, u.display_name`, eventID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Attendee{}
	for rows.Next() {
		var a Attendee
		if err := rows.Scan(&a.UserID, &a.DisplayName, &a.Email, &a.RSVP, &a.IsOrganizer); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *store) attendeeRSVP(ctx context.Context, eventID, uid string) (string, bool, error) {
	var rsvp string
	var org bool
	err := s.db.QueryRow(ctx, `SELECT rsvp, is_organizer FROM calendar_attendees WHERE event_id=$1 AND user_id=$2`, eventID, uid).
		Scan(&rsvp, &org)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, apperr.NotFound
	}
	return rsvp, org, err
}

func (s *store) setRSVP(ctx context.Context, eventID, uid, status string) error {
	_, err := s.db.Exec(ctx, `UPDATE calendar_attendees SET rsvp=$3 WHERE event_id=$1 AND user_id=$2`, eventID, uid, status)
	return err
}

func (s *store) addExdate(ctx context.Context, tid, id string, at time.Time) error {
	_, err := s.db.Exec(ctx, `
		UPDATE calendar_events SET exdates = array_append(exdates, $3), updated_at=now()
		WHERE id=$1 AND tenant_id=$2 AND NOT ($3 = ANY(exdates))`, id, tid, at)
	return err
}

func (s *store) delete(ctx context.Context, tid, id string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM calendar_events WHERE id=$1 AND tenant_id=$2`, id, tid)
	return err
}

// rowsFor returns the events any of users attends that may overlap [from, to):
// one-off events by range, every recurring series that started before `to`.
// Declined invitations are skipped when skipDeclined is set.
func (s *store) rowsFor(ctx context.Context, tid string, users []string, from, to time.Time, skipDeclined bool) ([]eventRow, error) {
	rows, err := s.db.Query(ctx, `
		SELECT `+eventCols+`, a.user_id, a.rsvp
		FROM calendar_attendees a JOIN calendar_events e ON e.id = a.event_id
		WHERE a.tenant_id=$1 AND a.user_id = ANY($2::text[])
		  AND (NOT $5 OR a.rsvp <> 'declined')
		  AND ((e.recurrence IS NULL AND e.start_at < $4 AND e.end_at > $3)
		       OR (e.recurrence IS NOT NULL AND e.start_at < $4))`, tid, users, from, to, skipDeclined)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []eventRow
	for rows.Next() {
		var r eventRow
		e, err := scanEvent(rows, &r.UserID, &r.RSVP)
		if err != nil {
			return nil, err
		}
		r.Event = e
		out = append(out, r)
	}
	return out, rows.Err()
}

// reminderCandidates returns, across all tenants, events with reminders that
// may have an occurrence starting within the horizon, with every attendee
// that has not declined.
func (s *store) reminderCandidates(ctx context.Context, now time.Time, horizon time.Duration) ([]eventRow, error) {
	rows, err := s.db.Query(ctx, `
		SELECT `+eventCols+`, a.user_id, a.rsvp
		FROM calendar_events e JOIN calendar_attendees a ON a.event_id = e.id
		WHERE cardinality(e.reminders) > 0 AND a.rsvp <> 'declined'
		  AND ((e.recurrence IS NULL AND e.start_at > $1::timestamptz - interval '10 minutes' AND e.start_at < $2)
		       OR (e.recurrence IS NOT NULL AND e.start_at < $2))`, now, now.Add(horizon))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []eventRow
	for rows.Next() {
		var r eventRow
		e, err := scanEvent(rows, &r.UserID, &r.RSVP)
		if err != nil {
			return nil, err
		}
		r.Event = e
		out = append(out, r)
	}
	return out, rows.Err()
}

// activeMembers lists everyone in the workspace, for company-wide meetings.
func (s *store) activeMembers(ctx context.Context, tid string) ([]string, error) {
	rows, err := s.db.Query(ctx, `SELECT user_id FROM memberships WHERE tenant_id=$1 AND status='active'`, tid)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// userNames resolves display names for free/busy responses.
func (s *store) userNames(ctx context.Context, ids []string) (map[string]string, error) {
	rows, err := s.db.Query(ctx, `SELECT id, display_name FROM users WHERE id = ANY($1::text[])`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var id, n string
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}
