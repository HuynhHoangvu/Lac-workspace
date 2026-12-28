package rooms

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
)

var errRoomTaken = apperr.Conflict.WithMessage("Phòng đã được đặt trong khoảng thời gian này")

type Store struct {
	db *pgxpool.Pool
}

func NewStore(db *pgxpool.Pool) *Store {
	return &Store{db: db}
}

func (s *Store) ListRooms(ctx context.Context, tenantID, status, building string) ([]MeetingRoom, error) {
	query := `
		SELECT id, tenant_id, name, building, floor, capacity, equipment, status, cover_url, created_at, updated_at
		FROM meeting_rooms
		WHERE tenant_id = $1
	`
	args := []any{tenantID}
	idx := 2

	if status != "" {
		query += fmt.Sprintf(" AND status = $%d", idx)
		args = append(args, status)
		idx++
	}

	if building != "" {
		query += fmt.Sprintf(" AND building ILIKE $%d", idx)
		args = append(args, "%"+building+"%")
	}

	query += " ORDER BY floor ASC, name ASC"

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list rooms: %w", err)
	}
	defer rows.Close()

	var list []MeetingRoom
	for rows.Next() {
		var r MeetingRoom
		var rawEquip []byte
		if err := rows.Scan(
			&r.ID, &r.TenantID, &r.Name, &r.Building, &r.Floor, &r.Capacity,
			&rawEquip, &r.Status, &r.CoverURL, &r.CreatedAt, &r.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan room: %w", err)
		}
		if len(rawEquip) > 0 {
			_ = json.Unmarshal(rawEquip, &r.Equipment)
		}
		if r.Equipment == nil {
			r.Equipment = []string{}
		}

		// Look up current or next upcoming booking
		var b RoomBooking
		bErr := s.db.QueryRow(ctx, `
			SELECT id, tenant_id, room_id, user_id, user_name, title, description, start_time, end_time, attendee_count, status, created_at
			FROM room_bookings
			WHERE tenant_id = $1 AND room_id = $2 AND end_time > NOW() AND status = 'confirmed'
			ORDER BY start_time ASC
			LIMIT 1
		`, tenantID, r.ID).Scan(
			&b.ID, &b.TenantID, &b.RoomID, &b.UserID, &b.UserName, &b.Title, &b.Description,
			&b.StartTime, &b.EndTime, &b.AttendeeCount, &b.Status, &b.CreatedAt,
		)
		if bErr == nil {
			r.NextBooking = &b
		}

		list = append(list, r)
	}
	if list == nil {
		list = []MeetingRoom{}
	}
	return list, nil
}

func (s *Store) GetRoom(ctx context.Context, tenantID, id string) (*MeetingRoom, error) {
	query := `
		SELECT id, tenant_id, name, building, floor, capacity, equipment, status, cover_url, created_at, updated_at
		FROM meeting_rooms
		WHERE tenant_id = $1 AND id = $2
	`
	var r MeetingRoom
	var rawEquip []byte

	err := s.db.QueryRow(ctx, query, tenantID, id).Scan(
		&r.ID, &r.TenantID, &r.Name, &r.Building, &r.Floor, &r.Capacity,
		&rawEquip, &r.Status, &r.CoverURL, &r.CreatedAt, &r.UpdatedAt,
	)
	if err == pgx.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get room: %w", err)
	}

	if len(rawEquip) > 0 {
		_ = json.Unmarshal(rawEquip, &r.Equipment)
	}
	if r.Equipment == nil {
		r.Equipment = []string{}
	}

	var b RoomBooking
	bErr := s.db.QueryRow(ctx, `
		SELECT id, tenant_id, room_id, user_id, user_name, title, description, start_time, end_time, attendee_count, status, created_at
		FROM room_bookings
		WHERE tenant_id = $1 AND room_id = $2 AND end_time > NOW() AND status = 'confirmed'
		ORDER BY start_time ASC
		LIMIT 1
	`, tenantID, r.ID).Scan(
		&b.ID, &b.TenantID, &b.RoomID, &b.UserID, &b.UserName, &b.Title, &b.Description,
		&b.StartTime, &b.EndTime, &b.AttendeeCount, &b.Status, &b.CreatedAt,
	)
	if bErr == nil {
		r.NextBooking = &b
	}

	return &r, nil
}

func (s *Store) CreateRoom(ctx context.Context, tenantID string, in CreateRoomInput) (*MeetingRoom, error) {
	rawEquip, _ := json.Marshal(in.Equipment)
	query := `
		INSERT INTO meeting_rooms (tenant_id, name, building, floor, capacity, equipment, status)
		VALUES ($1, $2, $3, $4, $5, $6, 'available')
		RETURNING id, tenant_id, name, building, floor, capacity, equipment, status, cover_url, created_at, updated_at
	`
	var r MeetingRoom
	var outEquip []byte
	err := s.db.QueryRow(ctx, query, tenantID, in.Name, in.Building, in.Floor, in.Capacity, rawEquip).Scan(
		&r.ID, &r.TenantID, &r.Name, &r.Building, &r.Floor, &r.Capacity,
		&outEquip, &r.Status, &r.CoverURL, &r.CreatedAt, &r.UpdatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("create room: %w", err)
	}
	if len(outEquip) > 0 {
		_ = json.Unmarshal(outEquip, &r.Equipment)
	}
	return &r, nil
}

func (s *Store) UpdateRoom(ctx context.Context, tenantID, id string, in UpdateRoomInput) (*MeetingRoom, error) {
	var rawEquip []byte
	if in.Equipment != nil {
		rawEquip, _ = json.Marshal(*in.Equipment)
	}
	query := `
		UPDATE meeting_rooms
		SET name = COALESCE($3, name),
		    building = COALESCE($4, building),
		    floor = COALESCE($5, floor),
		    capacity = COALESCE($6, capacity),
		    equipment = CASE WHEN $7::jsonb IS NOT NULL THEN $7::jsonb ELSE equipment END,
		    status = COALESCE($8, status),
		    updated_at = NOW()
		WHERE tenant_id = $1 AND id = $2
		RETURNING id, tenant_id, name, building, floor, capacity, equipment, status, cover_url, created_at, updated_at
	`
	var r MeetingRoom
	var outEquip []byte
	err := s.db.QueryRow(ctx, query, tenantID, id, in.Name, in.Building, in.Floor, in.Capacity, rawEquip, in.Status).Scan(
		&r.ID, &r.TenantID, &r.Name, &r.Building, &r.Floor, &r.Capacity,
		&outEquip, &r.Status, &r.CoverURL, &r.CreatedAt, &r.UpdatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("update room: %w", err)
	}
	if len(outEquip) > 0 {
		_ = json.Unmarshal(outEquip, &r.Equipment)
	}
	return &r, nil
}

func (s *Store) DeleteRoom(ctx context.Context, tenantID, id string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM meeting_rooms WHERE tenant_id = $1 AND id = $2`, tenantID, id)
	return err
}

func (s *Store) ListBookings(ctx context.Context, tenantID, roomID string) ([]RoomBooking, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, room_id, user_id, user_name, title, description, start_time, end_time, attendee_count, status, created_at
		FROM room_bookings
		WHERE tenant_id = $1 AND room_id = $2
		ORDER BY start_time ASC
	`, tenantID, roomID)
	if err != nil {
		return nil, fmt.Errorf("list bookings: %w", err)
	}
	defer rows.Close()

	var list []RoomBooking
	for rows.Next() {
		var b RoomBooking
		if err := rows.Scan(
			&b.ID, &b.TenantID, &b.RoomID, &b.UserID, &b.UserName, &b.Title, &b.Description,
			&b.StartTime, &b.EndTime, &b.AttendeeCount, &b.Status, &b.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan booking: %w", err)
		}
		list = append(list, b)
	}
	if list == nil {
		list = []RoomBooking{}
	}
	return list, nil
}

func (s *Store) BookRoom(ctx context.Context, tenantID, roomID, userID, userName string, in BookRoomInput) (*RoomBooking, error) {
	// Check conflict
	var conflictCount int
	err := s.db.QueryRow(ctx, `
		SELECT count(*)
		FROM room_bookings
		WHERE tenant_id = $1 AND room_id = $2 AND status = 'confirmed'
		  AND (start_time < $4 AND end_time > $3)
	`, tenantID, roomID, in.StartTime, in.EndTime).Scan(&conflictCount)
	if err != nil {
		return nil, fmt.Errorf("check conflict: %w", err)
	}
	if conflictCount > 0 {
		return nil, errRoomTaken
	}

	query := `
		INSERT INTO room_bookings (
			tenant_id, room_id, user_id, user_name, title, description,
			start_time, end_time, attendee_count, status
		) VALUES (
			$1, $2, $3, $4, $5, $6,
			$7, $8, $9, 'confirmed'
		)
		RETURNING id, tenant_id, room_id, user_id, user_name, title, description, start_time, end_time, attendee_count, status, created_at
	`
	var b RoomBooking
	err = s.db.QueryRow(ctx, query,
		tenantID, roomID, userID, userName, in.Title, in.Description,
		in.StartTime, in.EndTime, in.AttendeeCount,
	).Scan(
		&b.ID, &b.TenantID, &b.RoomID, &b.UserID, &b.UserName, &b.Title, &b.Description,
		&b.StartTime, &b.EndTime, &b.AttendeeCount, &b.Status, &b.CreatedAt,
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23P01" { // exclusion violation: lost a race for the slot
			return nil, errRoomTaken
		}
		return nil, fmt.Errorf("insert booking: %w", err)
	}
	return &b, nil
}

func (s *Store) CancelBooking(ctx context.Context, tenantID, bookingID string) error {
	_, err := s.db.Exec(ctx, `UPDATE room_bookings SET status = 'cancelled' WHERE tenant_id = $1 AND id = $2`, tenantID, bookingID)
	return err
}
