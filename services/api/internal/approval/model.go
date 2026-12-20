package approval

import (
	"time"
)

type FormField struct {
	ID          string   `json:"id"`
	Label       string   `json:"label"`
	Type        string   `json:"type"` // text, textarea, number, date, select, file
	Required    bool     `json:"required"`
	Placeholder string   `json:"placeholder,omitempty"`
	Options     []string `json:"options,omitempty"`
}

type Definition struct {
	ID           string      `json:"id"`
	TenantID     string      `json:"tenant_id"`
	Name         string      `json:"name"`
	Description  string      `json:"description"`
	Icon         string      `json:"icon"`
	GroupName    string      `json:"group_name"`
	FormSchema   []FormField `json:"form_schema"`
	ApproverType string      `json:"approver_type"` // admin, manager, specific_users
	ApproverIDs  []string    `json:"approver_ids"`
	Active       bool        `json:"active"`
	CreatedAt    time.Time   `json:"created_at"`
	UpdatedAt    time.Time   `json:"updated_at"`
}

type Request struct {
	ID             string         `json:"id"`
	TenantID       string         `json:"tenant_id"`
	DefinitionID   string         `json:"definition_id"`
	DefinitionName string         `json:"definition_name"`
	ApplicantID    string         `json:"applicant_id"`
	ApplicantName  string         `json:"applicant_name"`
	Title          string         `json:"title"`
	FormData       map[string]any `json:"form_data"`
	Status         string         `json:"status"` // pending, approved, rejected, cancelled
	CurrentStep    int            `json:"current_step"`
	CreatedAt      time.Time      `json:"created_at"`
	UpdatedAt      time.Time      `json:"updated_at"`
	Timeline       []TimelineItem `json:"timeline,omitempty"`
}

type TimelineItem struct {
	ID        string    `json:"id"`
	TenantID  string    `json:"tenant_id"`
	RequestID string    `json:"request_id"`
	ActorID   string    `json:"actor_id"`
	ActorName string    `json:"actor_name"`
	Action    string    `json:"action"` // submit, approve, reject, cancel, comment
	Comment   string    `json:"comment"`
	CreatedAt time.Time `json:"created_at"`
}

type CreateDefinitionInput struct {
	Name         string      `json:"name" validate:"required,max=120"`
	Description  string      `json:"description" validate:"max=500"`
	Icon         string      `json:"icon" validate:"max=50"`
	GroupName    string      `json:"group_name" validate:"required,max=50"`
	FormSchema   []FormField `json:"form_schema"`
	ApproverType string      `json:"approver_type" validate:"required,oneof=admin manager specific_users"`
	ApproverIDs  []string    `json:"approver_ids"`
}

type CreateRequestInput struct {
	DefinitionID string         `json:"definition_id" validate:"required"`
	Title        string         `json:"title" validate:"required,max=200"`
	FormData     map[string]any `json:"form_data" validate:"required"`
}

type ActionInput struct {
	Action  string `json:"action" validate:"required,oneof=approve reject cancel comment"`
	Comment string `json:"comment" validate:"max=1000"`
}
