package webinar

import (
	"time"
)

type Webinar struct {
	ID              string    `json:"id"`
	TenantID        string    `json:"tenant_id"`
	Title           string    `json:"title"`
	Description     string    `json:"description"`
	CoverURL        string    `json:"cover_url"`
	SpeakerName     string    `json:"speaker_name"`
	SpeakerTitle    string    `json:"speaker_title"`
	SpeakerAvatar   string    `json:"speaker_avatar"`
	Status          string    `json:"status"` // draft, scheduled, live, ended
	ScheduledStart  time.Time `json:"scheduled_start"`
	ScheduledEnd    time.Time `json:"scheduled_end"`
	StreamURL       string    `json:"stream_url"`
	IsPublic        bool      `json:"is_public"`
	MaxAttendees    int       `json:"max_attendees"`
	RecordingFileID *string   `json:"recording_file_id,omitempty"`
	CreatedBy       *string   `json:"created_by,omitempty"`
	AttendeeCount   int       `json:"attendee_count"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type Registration struct {
	ID           string    `json:"id"`
	TenantID     string    `json:"tenant_id"`
	WebinarID    string    `json:"webinar_id"`
	UserID       *string   `json:"user_id,omitempty"`
	Name         string    `json:"name"`
	Email        string    `json:"email"`
	Company      string    `json:"company"`
	RegisteredAt time.Time `json:"registered_at"`
	Attended     bool      `json:"attended"`
}

type QAItem struct {
	ID         string    `json:"id"`
	TenantID   string    `json:"tenant_id"`
	WebinarID  string    `json:"webinar_id"`
	UserID     *string   `json:"user_id,omitempty"`
	UserName   string    `json:"user_name"`
	Question   string    `json:"question"`
	Upvotes    int       `json:"upvotes"`
	IsAnswered bool      `json:"is_answered"`
	Answer     string    `json:"answer"`
	CreatedAt  time.Time `json:"created_at"`
}

type PollOption struct {
	ID    string `json:"id"`
	Text  string `json:"text"`
	Votes int    `json:"votes"`
}

type Poll struct {
	ID        string       `json:"id"`
	TenantID  string       `json:"tenant_id"`
	WebinarID string       `json:"webinar_id"`
	Question  string       `json:"question"`
	Options   []PollOption `json:"options"`
	Status    string       `json:"status"`
	CreatedAt time.Time    `json:"created_at"`
}

// DTOs
type CreateWebinarInput struct {
	Title          string    `json:"title"`
	Description    string    `json:"description"`
	CoverURL       string    `json:"cover_url"`
	SpeakerName    string    `json:"speaker_name"`
	SpeakerTitle   string    `json:"speaker_title"`
	SpeakerAvatar  string    `json:"speaker_avatar"`
	ScheduledStart time.Time `json:"scheduled_start"`
	ScheduledEnd   time.Time `json:"scheduled_end"`
	StreamURL      string    `json:"stream_url"`
	IsPublic       bool      `json:"is_public"`
	MaxAttendees   int       `json:"max_attendees"`
}

type UpdateWebinarInput struct {
	Title          *string    `json:"title,omitempty"`
	Description    *string    `json:"description,omitempty"`
	CoverURL       *string    `json:"cover_url,omitempty"`
	SpeakerName    *string    `json:"speaker_name,omitempty"`
	SpeakerTitle   *string    `json:"speaker_title,omitempty"`
	SpeakerAvatar  *string    `json:"speaker_avatar,omitempty"`
	Status         *string    `json:"status,omitempty"`
	ScheduledStart *time.Time `json:"scheduled_start,omitempty"`
	ScheduledEnd   *time.Time `json:"scheduled_end,omitempty"`
	StreamURL      *string    `json:"stream_url,omitempty"`
	IsPublic       *bool      `json:"is_public,omitempty"`
	MaxAttendees   *int       `json:"max_attendees,omitempty"`
}

type RegisterInput struct {
	Name    string `json:"name"`
	Email   string `json:"email"`
	Company string `json:"company"`
}

type AskQAInput struct {
	Question string `json:"question"`
	UserName string `json:"user_name"`
}

type AnswerQAInput struct {
	Answer string `json:"answer"`
}

type CreatePollInput struct {
	Question string   `json:"question"`
	Options  []string `json:"options"`
}

type VotePollInput struct {
	OptionID string `json:"option_id"`
}
