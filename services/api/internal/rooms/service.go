package rooms

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
)

type Service struct {
	store *Store
	db    *pgxpool.Pool
}

func NewService(db *pgxpool.Pool) *Service {
	return &Service{
		store: NewStore(db),
		db:    db,
	}
}

const bookingOwner = `SELECT array_remove(ARRAY[user_id], NULL) FROM room_bookings WHERE id = $1 AND tenant_id = $2`

func wrap(err error) error {
	if err == nil {
		return nil
	}
	var ae *apperr.Error
	if errors.As(err, &ae) {
		return err
	}
	return apperr.Internal.WithCause(err)
}

func (s *Service) getUserName(ctx context.Context, userID string) string {
	var name string
	err := s.db.QueryRow(ctx, `SELECT COALESCE(display_name, 'Người dùng') FROM users WHERE id = $1`, userID).Scan(&name)
	if err != nil || name == "" {
		return "Người dùng"
	}
	return name
}

func (s *Service) Rooms(ctx context.Context, status, building string) ([]MeetingRoom, error) {
	tid := reqctx.TenantID(ctx)
	list, err := s.store.ListRooms(ctx, tid, status, building)
	return list, wrap(err)
}

func (s *Service) RoomByID(ctx context.Context, id string) (*MeetingRoom, error) {
	tid := reqctx.TenantID(ctx)
	r, err := s.store.GetRoom(ctx, tid, id)
	if err != nil {
		return nil, wrap(err)
	}
	if r == nil {
		return nil, apperr.NotFound.WithMessage("Không tìm thấy phòng họp")
	}
	return r, nil
}

func (s *Service) CreateRoom(ctx context.Context, in CreateRoomInput) (*MeetingRoom, error) {
	if err := ownership.RequireAdmin(ctx); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	if in.Capacity <= 0 {
		in.Capacity = 8
	}
	r, err := s.store.CreateRoom(ctx, tid, in)
	return r, wrap(err)
}

func (s *Service) UpdateRoom(ctx context.Context, id string, in UpdateRoomInput) (*MeetingRoom, error) {
	if err := ownership.RequireAdmin(ctx); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	r, err := s.store.UpdateRoom(ctx, tid, id, in)
	return r, wrap(err)
}

func (s *Service) DeleteRoom(ctx context.Context, id string) error {
	if err := ownership.RequireAdmin(ctx); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	return wrap(s.store.DeleteRoom(ctx, tid, id))
}

func (s *Service) Bookings(ctx context.Context, roomID string) ([]RoomBooking, error) {
	tid := reqctx.TenantID(ctx)
	list, err := s.store.ListBookings(ctx, tid, roomID)
	return list, wrap(err)
}

func (s *Service) BookRoom(ctx context.Context, roomID string, in BookRoomInput) (*RoomBooking, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	userName := s.getUserName(ctx, uid)

	// The room must belong to this workspace (RoomByID is tenant-scoped).
	if _, err := s.RoomByID(ctx, roomID); err != nil {
		return nil, err
	}

	if in.StartTime.IsZero() {
		in.StartTime = time.Now()
	}
	if in.EndTime.IsZero() || !in.EndTime.After(in.StartTime) {
		in.EndTime = in.StartTime.Add(1 * time.Hour)
	}
	if in.AttendeeCount <= 0 {
		in.AttendeeCount = 4
	}

	b, err := s.store.BookRoom(ctx, tid, roomID, uid, userName, in)
	if err != nil {
		return nil, apperr.BadRequest.WithMessage(err.Error())
	}
	return b, nil
}

func (s *Service) CancelBooking(ctx context.Context, bookingID string) error {
	if err := ownership.Require(ctx, s.db, bookingOwner, bookingID); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	return wrap(s.store.CancelBooking(ctx, tid, bookingID))
}
