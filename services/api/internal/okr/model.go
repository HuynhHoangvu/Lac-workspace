package okr

import "time"

type Cycle struct {
	ID        string    `json:"id"`
	TenantID  string    `json:"tenant_id"`
	Title     string    `json:"title"`
	StartDate string    `json:"start_date"` // YYYY-MM-DD
	EndDate   string    `json:"end_date"`   // YYYY-MM-DD
	Status    string    `json:"status"`     // active, closed, upcoming
	CreatedAt time.Time `json:"created_at"`
}

type KeyResult struct {
	ID           string    `json:"id"`
	TenantID     string    `json:"tenant_id"`
	ObjectiveID  string    `json:"objective_id"`
	Title        string    `json:"title"`
	Type         string    `json:"type"` // percentage, number, currency, boolean
	StartValue   float64   `json:"start_value"`
	TargetValue  float64   `json:"target_value"`
	CurrentValue float64   `json:"current_value"`
	Unit         string    `json:"unit"`
	Confidence   float64   `json:"confidence"` // 1.0 - 10.0
	OwnerID      string    `json:"owner_id"`
	OwnerName    string    `json:"owner_name"`
	Progress     float64   `json:"progress"` // computed percentage (0 - 100)
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type Checkin struct {
	ID            string    `json:"id"`
	TenantID      string    `json:"tenant_id"`
	KeyResultID   string    `json:"key_result_id"`
	ObjectiveID   string    `json:"objective_id"`
	UserID        string    `json:"user_id"`
	UserName      string    `json:"user_name"`
	PreviousValue float64   `json:"previous_value"`
	NewValue      float64   `json:"new_value"`
	Confidence    float64   `json:"confidence"`
	Note          string    `json:"note"`
	CreatedAt     time.Time `json:"created_at"`
}

type Objective struct {
	ID             string      `json:"id"`
	TenantID       string      `json:"tenant_id"`
	CycleID        string      `json:"cycle_id"`
	Title          string      `json:"title"`
	Description    string      `json:"description"`
	Level          string      `json:"level"` // company, department, individual
	DepartmentID   *string     `json:"department_id,omitempty"`
	DepartmentName string      `json:"department_name"`
	OwnerID        string      `json:"owner_id"`
	OwnerName      string      `json:"owner_name"`
	OwnerAvatar    string      `json:"owner_avatar"`
	Status         string      `json:"status"`   // on_track, at_risk, behind, achieved
	Progress       float64     `json:"progress"` // percentage
	ParentID       *string     `json:"parent_id,omitempty"`
	KeyResults     []KeyResult `json:"key_results"`
	Children       []Objective `json:"children,omitempty"`
	CreatedAt      time.Time   `json:"created_at"`
	UpdatedAt      time.Time   `json:"updated_at"`
}

type CreateCycleInput struct {
	Title     string `json:"title" validate:"required,max=100"`
	StartDate string `json:"start_date" validate:"required"`
	EndDate   string `json:"end_date" validate:"required"`
	Status    string `json:"status" validate:"omitempty,oneof=active closed upcoming"`
}

type CreateObjectiveInput struct {
	CycleID        string  `json:"cycle_id" validate:"required"`
	Title          string  `json:"title" validate:"required,max=255"`
	Description    string  `json:"description"`
	Level          string  `json:"level" validate:"required,oneof=company department individual"`
	DepartmentID   *string `json:"department_id"`
	DepartmentName string  `json:"department_name"`
	OwnerID        string  `json:"owner_id"`
	OwnerName      string  `json:"owner_name"`
	ParentID       *string `json:"parent_id"`
}

type UpdateObjectiveInput struct {
	Title          *string  `json:"title" validate:"omitempty,max=255"`
	Description    *string  `json:"description"`
	Level          *string  `json:"level" validate:"omitempty,oneof=company department individual"`
	DepartmentID   *string  `json:"department_id"`
	DepartmentName *string  `json:"department_name"`
	OwnerID        *string  `json:"owner_id"`
	OwnerName      *string  `json:"owner_name"`
	Status         *string  `json:"status" validate:"omitempty,oneof=on_track at_risk behind achieved"`
	Progress       *float64 `json:"progress"`
	ParentID       *string  `json:"parent_id"`
}

type CreateKeyResultInput struct {
	ObjectiveID  string  `json:"objective_id" validate:"required"`
	Title        string  `json:"title" validate:"required,max=255"`
	Type         string  `json:"type" validate:"required,oneof=percentage number currency boolean"`
	StartValue   float64 `json:"start_value"`
	TargetValue  float64 `json:"target_value"`
	CurrentValue float64 `json:"current_value"`
	Unit         string  `json:"unit"`
	Confidence   float64 `json:"confidence"`
	OwnerID      string  `json:"owner_id"`
	OwnerName    string  `json:"owner_name"`
}

type UpdateKeyResultInput struct {
	Title        *string  `json:"title" validate:"omitempty,max=255"`
	TargetValue  *float64 `json:"target_value"`
	CurrentValue *float64 `json:"current_value"`
	Unit         *string  `json:"unit"`
	Confidence   *float64 `json:"confidence"`
	OwnerID      *string  `json:"owner_id"`
	OwnerName    *string  `json:"owner_name"`
}

type CreateCheckinInput struct {
	NewValue   float64 `json:"new_value" validate:"required"`
	Confidence float64 `json:"confidence" validate:"required"`
	Note       string  `json:"note"`
}

type OkrStats struct {
	TotalObjectives int     `json:"total_objectives"`
	OnTrackCount    int     `json:"on_track_count"`
	AtRiskCount     int     `json:"at_risk_count"`
	BehindCount     int     `json:"behind_count"`
	AchievedCount   int     `json:"achieved_count"`
	AverageProgress float64 `json:"average_progress"`
}
