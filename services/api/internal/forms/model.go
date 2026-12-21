package forms

import "time"

type FormField struct {
	ID          string   `json:"id"`
	Label       string   `json:"label"`
	Type        string   `json:"type"` // text, textarea, single_choice, multiple_choice, number, date, rating
	Required    bool     `json:"required"`
	Placeholder string   `json:"placeholder,omitempty"`
	Options     []string `json:"options,omitempty"`
}

type FormSettings struct {
	IsPublic       bool   `json:"is_public"`
	AllowMultiple  bool   `json:"allow_multiple"`
	RequireLogin   bool   `json:"require_login"`
	NotifyOnSubmit bool   `json:"notify_on_submit"`
	SubmitButton   string `json:"submit_button,omitempty"`
	// BaseTableID is the Base table every response is copied into; set only through LinkBase.
	BaseTableID string `json:"base_table_id,omitempty"`
}

type Form struct {
	ID            string       `json:"id"`
	TenantID      string       `json:"tenant_id"`
	CreatorID     string       `json:"creator_id"`
	CreatorName   string       `json:"creator_name,omitempty"`
	Title         string       `json:"title"`
	Description   string       `json:"description"`
	Schema        []FormField  `json:"schema"`
	Settings      FormSettings `json:"settings"`
	Status        string       `json:"status"` // draft, published, closed
	ResponseCount int          `json:"response_count"`
	CreatedAt     time.Time    `json:"created_at"`
	UpdatedAt     time.Time    `json:"updated_at"`
}

type FormResponse struct {
	ID              string         `json:"id"`
	TenantID        string         `json:"tenant_id"`
	FormID          string         `json:"form_id"`
	RespondentID    *string        `json:"respondent_id,omitempty"`
	RespondentName  string         `json:"respondent_name"`
	RespondentEmail string         `json:"respondent_email"`
	Answers         map[string]any `json:"answers"`
	CreatedAt       time.Time      `json:"created_at"`
}

type FieldStat struct {
	FieldID      string         `json:"field_id"`
	Label        string         `json:"label"`
	Type         string         `json:"type"`
	OptionCounts map[string]int `json:"option_counts,omitempty"`
	Average      *float64       `json:"average,omitempty"`
	TotalAnswers int            `json:"total_answers"`
}

type FormStats struct {
	TotalResponses int         `json:"total_responses"`
	Fields         []FieldStat `json:"fields"`
}

type CreateFormInput struct {
	Title       string        `json:"title" validate:"required,max=200"`
	Description string        `json:"description" validate:"max=2000"`
	Schema      []FormField   `json:"schema"`
	Settings    *FormSettings `json:"settings"`
	Status      string        `json:"status" validate:"omitempty,oneof=draft published closed"`
}

type UpdateFormInput struct {
	Title       *string       `json:"title" validate:"omitempty,max=200"`
	Description *string       `json:"description" validate:"omitempty,max=2000"`
	Schema      []FormField   `json:"schema"`
	Settings    *FormSettings `json:"settings"`
	Status      *string       `json:"status" validate:"omitempty,oneof=draft published closed"`
}

type SubmitResponseInput struct {
	RespondentName  string         `json:"respondent_name" validate:"max=120"`
	RespondentEmail string         `json:"respondent_email" validate:"omitempty,email"`
	Answers         map[string]any `json:"answers" validate:"required"`
}
