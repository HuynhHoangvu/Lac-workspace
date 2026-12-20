package rooms

import (
	"time"
)

type MeetingRoom struct {
	ID          string       `json:"id"`
	TenantID    string       `json:"tenant_id"`
	Name        string       `json:"name"`
	Building    string       `json:"building"`
	Floor       string       `json:"floor"`
	Capacity    int          `json:"capacity"`
	Equipment   []string     `json:"equipment"`
	Status      string       `json:"status"` // available, maintenance, closed
	CoverURL    string       `json:"cover_url"`
	NextBooking *RoomBooking `json:"next_booking,omitempty"`
	CreatedAt   time.Time    `json:"created_at"`
	UpdatedAt   time.Time    `json:"updated_at"`
}

type RoomBooking struct {
	ID            string    `json:"id"`
	TenantID      string    `json:"tenant_id"`
	RoomID        string    `json:"room_id"`
	UserID        string    `json:"user_id"`
	UserName      string    `json:"user_name"`
	Title         string    `json:"title"`
	Description   string    `json:"description"`
	StartTime     time.Time `json:"start_time"`
	EndTime       time.Time `json:"end_time"`
	AttendeeCount int       `json:"attendee_count"`
	Status        string    `json:"status"` // confirmed, cancelled
	CreatedAt     time.Time `json:"created_at"`
}

type CreateRoomInput struct {
	Name      string   `json:"name"`
	Building  string   `json:"building"`
	Floor     string   `json:"floor"`
	Capacity  int      `json:"capacity"`
	Equipment []string `json:"equipment"`
}

type UpdateRoomInput struct {
	Name      *string   `json:"name,omitempty"`
	Building  *string   `json:"building,omitempty"`
	Floor     *string   `json:"floor,omitempty"`
	Capacity  *int      `json:"capacity,omitempty"`
	Equipment *[]string `json:"equipment,omitempty"`
	Status    *string   `json:"status,omitempty"`
}

type BookRoomInput struct {
	Title         string    `json:"title"`
	Description   string    `json:"description"`
	StartTime     time.Time `json:"start_time"`
	EndTime       time.Time `json:"end_time"`
	AttendeeCount int       `json:"attendee_count"`
}
