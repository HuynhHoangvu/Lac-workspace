package minutes

import "time"

type TranscriptSegment struct {
	Speaker   string `json:"speaker"`
	Timestamp string `json:"timestamp"` // e.g. "01:24"
	Text      string `json:"text"`
}

type ActionItem struct {
	ID        string `json:"id"`
	Task      string `json:"task"`
	Assignee  string `json:"assignee"`
	DueDate   string `json:"due_date,omitempty"`
	Completed bool   `json:"completed"`
}

type Minute struct {
	ID              string              `json:"id"`
	TenantID        string              `json:"tenant_id"`
	CreatorID       string              `json:"creator_id"`
	CreatorName     string              `json:"creator_name,omitempty"`
	MeetingID       *string             `json:"meeting_id,omitempty"`
	MeetingTitle    string              `json:"meeting_title,omitempty"`
	Title           string              `json:"title"`
	RecordingURL    string              `json:"recording_url"`
	DurationSeconds int                 `json:"duration_seconds"`
	Status          string              `json:"status"` // recording, processing, ready
	Summary         string              `json:"summary"`
	KeyPoints       []string            `json:"key_points"`
	ActionItems     []ActionItem        `json:"action_items"`
	Transcript      []TranscriptSegment `json:"transcript"`
	Notes           string              `json:"notes"`
	CreatedAt       time.Time           `json:"created_at"`
	UpdatedAt       time.Time           `json:"updated_at"`
}

type CreateMinuteInput struct {
	MeetingID       *string             `json:"meeting_id"`
	Title           string              `json:"title" validate:"required,max=200"`
	DurationSeconds int                 `json:"duration_seconds"`
	RecordingURL    string              `json:"recording_url"`
	Summary         string              `json:"summary"`
	KeyPoints       []string            `json:"key_points"`
	ActionItems     []ActionItem        `json:"action_items"`
	Transcript      []TranscriptSegment `json:"transcript"`
	Notes           string              `json:"notes"`
}

type UpdateMinuteInput struct {
	Title       *string             `json:"title" validate:"omitempty,max=200"`
	Summary     *string             `json:"summary"`
	KeyPoints   []string            `json:"key_points"`
	ActionItems []ActionItem        `json:"action_items"`
	Transcript  []TranscriptSegment `json:"transcript"`
	Notes       *string             `json:"notes"`
	Status      *string             `json:"status" validate:"omitempty,oneof=recording processing ready"`
}

type ToggleActionItemInput struct {
	Completed bool `json:"completed"`
}
