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

// Step is one level of a template. Type: manager (the sender's head), hr, admin, users.
// When set, the step only applies if the number in that form field reaches Min.
type Step struct {
	Type    string     `json:"type"`
	UserIDs []string   `json:"user_ids,omitempty"`
	When    *Condition `json:"when,omitempty"`
}

type Condition struct {
	Field string  `json:"field"`
	Min   float64 `json:"min"`
}

type Definition struct {
	ID           string      `json:"id"`
	TenantID     string      `json:"tenant_id"`
	Name         string      `json:"name"`
	Description  string      `json:"description"`
	Icon         string      `json:"icon"`
	GroupName    string      `json:"group_name"`
	Kind         string      `json:"kind"` // "" or "leave"
	FormSchema   []FormField `json:"form_schema"`
	Steps        []Step      `json:"steps"`
	ApproverType string      `json:"approver_type"` // legacy, kept for old clients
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
	StepApprovers  [][]string     `json:"step_approvers"`
	CanAct         bool           `json:"can_act"`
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

type Delegation struct {
	ID         string `json:"id"`
	UserID     string `json:"user_id"`
	DelegateID string `json:"delegate_id"`
	FromDate   string `json:"from_date"`
	ToDate     string `json:"to_date"`
}

type CreateDefinitionInput struct {
	Name         string      `json:"name" validate:"required,max=120"`
	Description  string      `json:"description" validate:"max=500"`
	Icon         string      `json:"icon" validate:"max=50"`
	GroupName    string      `json:"group_name" validate:"required,max=50"`
	Kind         string      `json:"kind" validate:"omitempty,oneof=leave"`
	FormSchema   []FormField `json:"form_schema"`
	Steps        []Step      `json:"steps" validate:"max=6"`
	ApproverType string      `json:"approver_type" validate:"omitempty,oneof=admin manager specific_users"`
	ApproverIDs  []string    `json:"approver_ids"`
	Active       *bool       `json:"active"`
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

type DelegationInput struct {
	DelegateID string `json:"delegate_id" validate:"required"`
	FromDate   string `json:"from_date" validate:"required"`
	ToDate     string `json:"to_date" validate:"required"`
}
