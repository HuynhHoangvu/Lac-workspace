package meetings

import (
	"encoding/json"
	"time"
)

type MeetingDTO struct {
	ID        string     `json:"id"`
	Title     string     `json:"title"`
	RoomName  string     `json:"room_name"`
	Status    string     `json:"status"`
	CreatedBy string     `json:"created_by"`
	CreatedAt time.Time  `json:"created_at"`
	EndedAt   *time.Time `json:"ended_at,omitempty"`

	ListenOnly    bool `json:"listen_only"`
	ShareHostOnly bool `json:"share_host_only"`
	WaitingRoom   bool `json:"waiting_room"`
	Locked        bool `json:"locked"`
}

func toMeetingDTO(m Meeting) MeetingDTO {
	return MeetingDTO{
		ID: m.ID, Title: m.Title, RoomName: m.RoomName, Status: m.Status,
		CreatedBy: m.CreatedBy, CreatedAt: m.CreatedAt, EndedAt: m.EndedAt,
		ListenOnly: m.ListenOnly, ShareHostOnly: m.ShareHostOnly, WaitingRoom: m.WaitingRoom, Locked: m.Locked,
	}
}

type TokenDTO struct {
	Waiting  bool   `json:"waiting"` // a host has to let the caller in first; ask again until a token comes
	Token    string `json:"token"`
	URL      string `json:"url"`
	RoomName string `json:"room_name"`
	Identity string `json:"identity"`

	// Built-in video: Token is the tab's session, media goes straight between browsers.
	BuiltIn    bool            `json:"built_in"`
	Name       string          `json:"name,omitempty"`
	ICEServers json.RawMessage `json:"ice_servers,omitempty"`
}
