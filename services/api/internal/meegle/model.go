package meegle

import "time"

type Project struct {
	ID          string    `json:"id"`
	TenantID    string    `json:"tenant_id"`
	Name        string    `json:"name"`
	Key         string    `json:"key"`
	Description string    `json:"description"`
	Icon        string    `json:"icon"`
	Color       string    `json:"color"`
	Status      string    `json:"status"` // planning, active, on_hold, completed, archived
	OwnerID     string    `json:"owner_id"`
	OwnerName   string    `json:"owner_name"`
	StartDate   *string   `json:"start_date,omitempty"`
	TargetDate  *string   `json:"target_date,omitempty"`
	TaskCount   int       `json:"task_count"`
	DoneCount   int       `json:"done_count"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type Sprint struct {
	ID        string    `json:"id"`
	TenantID  string    `json:"tenant_id"`
	ProjectID string    `json:"project_id"`
	Name      string    `json:"name"`
	Goal      string    `json:"goal"`
	StartDate *string   `json:"start_date,omitempty"`
	EndDate   *string   `json:"end_date,omitempty"`
	Status    string    `json:"status"` // planning, active, completed
	CreatedAt time.Time `json:"created_at"`
}

type Task struct {
	ID             string    `json:"id"`
	TenantID       string    `json:"tenant_id"`
	ProjectID      string    `json:"project_id"`
	SprintID       *string   `json:"sprint_id,omitempty"`
	ParentTaskID   *string   `json:"parent_task_id,omitempty"`
	Title          string    `json:"title"`
	Description    string    `json:"description"`
	Status         string    `json:"status"`   // todo, in_progress, review, done
	Priority       string    `json:"priority"` // urgent, high, medium, low
	AssigneeID     *string   `json:"assignee_id,omitempty"`
	AssigneeName   string    `json:"assignee_name"`
	AssigneeAvatar string    `json:"assignee_avatar"`
	ReporterID     string    `json:"reporter_id"`
	ReporterName   string    `json:"reporter_name"`
	DueDate        *string   `json:"due_date,omitempty"`
	EstimateHours  float64   `json:"estimate_hours"`
	LoggedHours    float64   `json:"logged_hours"`
	Position       float64   `json:"position"`
	Attachments    []string  `json:"attachments"`
	Tags           []string  `json:"tags"`
	SubtaskCount   int       `json:"subtask_count"`
	SubtaskDone    int       `json:"subtask_done"`
	ProjectName    string    `json:"project_name,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

type ProjectMember struct {
	UserID      string `json:"user_id"`
	DisplayName string `json:"display_name"`
	IsOwner     bool   `json:"is_owner"`
}

type TaskComment struct {
	ID         string    `json:"id"`
	TenantID   string    `json:"tenant_id"`
	TaskID     string    `json:"task_id"`
	UserID     string    `json:"user_id"`
	UserName   string    `json:"user_name"`
	UserAvatar string    `json:"user_avatar"`
	Comment    string    `json:"comment"`
	CreatedAt  time.Time `json:"created_at"`
}

type CreateProjectInput struct {
	Name        string  `json:"name" validate:"required,max=255"`
	Key         string  `json:"key" validate:"required,max=10"`
	Description string  `json:"description"`
	Icon        string  `json:"icon"`
	Color       string  `json:"color"`
	StartDate   *string `json:"start_date"`
	TargetDate  *string `json:"target_date"`
}

type UpdateProjectInput struct {
	Name        *string `json:"name" validate:"omitempty,max=255"`
	Description *string `json:"description"`
	Status      *string `json:"status" validate:"omitempty,oneof=planning active on_hold completed archived"`
	StartDate   *string `json:"start_date"`
	TargetDate  *string `json:"target_date"`
}

type CreateSprintInput struct {
	Name      string  `json:"name" validate:"required,max=255"`
	Goal      string  `json:"goal"`
	StartDate *string `json:"start_date"`
	EndDate   *string `json:"end_date"`
}

type CreateTaskInput struct {
	SprintID      *string  `json:"sprint_id"`
	ParentTaskID  *string  `json:"parent_task_id"`
	Title         string   `json:"title" validate:"required,max=255"`
	Description   string   `json:"description"`
	Status        string   `json:"status" validate:"omitempty,oneof=todo in_progress review done"`
	Priority      string   `json:"priority" validate:"omitempty,oneof=urgent high medium low"`
	AssigneeID    *string  `json:"assignee_id"`
	AssigneeName  string   `json:"assignee_name"`
	DueDate       *string  `json:"due_date"`
	EstimateHours float64  `json:"estimate_hours"`
	Tags          []string `json:"tags"`
}

// UpdateTaskInput: a nil pointer keeps the current value; "" clears sprint, assignee or due date.
type UpdateTaskInput struct {
	SprintID      *string  `json:"sprint_id"`
	Title         *string  `json:"title" validate:"omitempty,max=255"`
	Description   *string  `json:"description"`
	Status        *string  `json:"status" validate:"omitempty,oneof=todo in_progress review done"`
	Priority      *string  `json:"priority" validate:"omitempty,oneof=urgent high medium low"`
	AssigneeID    *string  `json:"assignee_id"`
	AssigneeName  *string  `json:"assignee_name"`
	DueDate       *string  `json:"due_date"`
	EstimateHours *float64 `json:"estimate_hours"`
	LoggedHours   *float64 `json:"logged_hours"`
	Tags          []string `json:"tags"`
	Attachments   []string `json:"attachments"`
}

type MoveTaskInput struct {
	Status   string  `json:"status" validate:"required,oneof=todo in_progress review done"`
	Position float64 `json:"position"`
}

type CreateCommentInput struct {
	Comment string `json:"comment" validate:"required,max=2000"`
}
