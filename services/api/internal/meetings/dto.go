package meetings

import "time"

type MeetingDTO struct {
	ID        string     `json:"id"`
	Title     string     `json:"title"`
	RoomName  string     `json:"room_name"`
	Status    string     `json:"status"`
	CreatedBy string     `json:"created_by"`
	CreatedAt time.Time  `json:"created_at"`
	EndedAt   *time.Time `json:"ended_at,omitempty"`
}

func toMeetingDTO(m Meeting) MeetingDTO {
	return MeetingDTO{
		ID: m.ID, Title: m.Title, RoomName: m.RoomName, Status: m.Status,
		CreatedBy: m.CreatedBy, CreatedAt: m.CreatedAt, EndedAt: m.EndedAt,
	}
}

type TokenDTO struct {
	Token    string `json:"token"`
	URL      string `json:"url"`
	RoomName string `json:"room_name"`
	Identity string `json:"identity"`
}
