package slides

import "time"

type SlideDeck struct {
	ID          string    `json:"id"`
	TenantID    string    `json:"tenant_id"`
	SpaceID     *string   `json:"space_id,omitempty"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Theme       string    `json:"theme"`        // light, dark, minimal, slate
	AspectRatio string    `json:"aspect_ratio"` // 16:9, 4:3
	Visibility  string    `json:"visibility"`   // workspace, private
	CreatedBy   string    `json:"created_by"`
	CreatorName string    `json:"creator_name"`
	SlideCount  int       `json:"slide_count"`
	Slides      []Slide   `json:"slides,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type Slide struct {
	ID          string         `json:"id"`
	TenantID    string         `json:"tenant_id"`
	DeckID      string         `json:"deck_id"`
	SlideOrder  int            `json:"slide_order"`
	Layout      string         `json:"layout"` // title_slide, bullets, two_columns, metric_highlight, quote, blank
	Title       string         `json:"title"`
	Subtitle    string         `json:"subtitle"`
	Content     map[string]any `json:"content"`
	Notes       string         `json:"notes"` // Speaker notes
	Background  map[string]any `json:"background"`
	Attachments []string       `json:"attachments"` // file IDs
	CreatedAt   time.Time      `json:"created_at"`
	UpdatedAt   time.Time      `json:"updated_at"`
}

type CreateDeckInput struct {
	SpaceID     *string `json:"space_id"`
	Title       string  `json:"title" validate:"required,max=255"`
	Description string  `json:"description"`
	Theme       string  `json:"theme" validate:"omitempty,oneof=light dark minimal slate"`
	AspectRatio string  `json:"aspect_ratio" validate:"omitempty,oneof=16:9 4:3"`
	Visibility  string  `json:"visibility" validate:"omitempty,oneof=workspace private"`
}

type UpdateDeckInput struct {
	Title       *string `json:"title" validate:"omitempty,max=255"`
	Description *string `json:"description"`
	Theme       *string `json:"theme" validate:"omitempty,oneof=light dark minimal slate"`
	AspectRatio *string `json:"aspect_ratio" validate:"omitempty,oneof=16:9 4:3"`
	Visibility  *string `json:"visibility" validate:"omitempty,oneof=workspace private"`
}

type CreateSlideInput struct {
	Layout     string         `json:"layout" validate:"omitempty,oneof=title_slide bullets two_columns metric_highlight quote blank"`
	Title      string         `json:"title"`
	Subtitle   string         `json:"subtitle"`
	Content    map[string]any `json:"content"`
	Notes      string         `json:"notes"`
	Background map[string]any `json:"background"`
}

type UpdateSlideInput struct {
	Layout      *string        `json:"layout" validate:"omitempty,oneof=title_slide bullets two_columns metric_highlight quote blank"`
	Title       *string        `json:"title"`
	Subtitle    *string        `json:"subtitle"`
	Content     map[string]any `json:"content"`
	Notes       *string        `json:"notes"`
	Background  map[string]any `json:"background"`
	Attachments []string       `json:"attachments"`
}

type ReorderSlidesInput struct {
	SlideIDs []string `json:"slide_ids" validate:"required"`
}
