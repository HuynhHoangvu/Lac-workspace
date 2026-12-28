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

// Step is one level of a template. Type: manager (the sender's head, Level 1 or higher up),
// dept_head (the head of DeptID), hr, admin, users. Mode "all" needs every approver of the step;
// the default "any" needs one. When limits the step to some requests.
type Step struct {
	Type    string     `json:"type"`
	UserIDs []string   `json:"user_ids,omitempty"`
	Level   int        `json:"level,omitempty"`
	DeptID  string     `json:"dept_id,omitempty"`
	Mode    string     `json:"mode,omitempty"`
	When    *Condition `json:"when,omitempty"`
}

// Condition: the number in form field Field reaches Min, and/or the sender is in one of DeptIDs
// (sub-departments included).
type Condition struct {
	Field   string   `json:"field,omitempty"`
	Min     float64  `json:"min,omitempty"`
	DeptIDs []string `json:"dept_ids,omitempty"`
}

type Definition struct {
	ID           string      `json:"id"`
	TenantID     string      `json:"tenant_id"`
	Name         string      `json:"name"`
	Description  string      `json:"description"`
	Icon         string      `json:"icon"`
	GroupName    string      `json:"group_name"`
	Kind         string      `json:"kind"`      // "" or "leave"
	SLAHours     int         `json:"sla_hours"` // hours a step may wait before a reminder; 0 = no deadline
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
	StepModes      []string       `json:"step_modes"`
	CanAct         bool           `json:"can_act"`
	DueAt          *time.Time     `json:"due_at"`     // when the current step is due; nil without a deadline
	DecidedAt      *time.Time     `json:"decided_at"` // when it was approved, rejected or cancelled
	Overdue        bool           `json:"overdue"`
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
	SLAHours     *int        `json:"sla_hours" validate:"omitempty,min=0,max=720"`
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
