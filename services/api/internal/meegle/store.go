package meegle

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/pglock"
)

type store struct {
	db pglock.DB
}

func newStore(db *pgxpool.Pool) *store {
	return &store{db: db}
}

func (s *store) seedDefaultsIfEmpty(ctx context.Context, tenantID, userID, userName string) error {
	return pglock.SeedOnce(ctx, s.db, "meegle_projects", tenantID, func(tx pglock.DB) error {
		return (&store{db: tx}).seedDefaults(ctx, tenantID, userID, userName)
	})
}

func (s *store) seedDefaults(ctx context.Context, tenantID, userID, userName string) error {
	prjID := "prj-" + id.New()
	_, err := s.db.Exec(ctx, `
		INSERT INTO meegle_projects (id, tenant_id, name, key, description, status, owner_id, owner_name, start_date, target_date)
		VALUES ($1, $2, $3, 'LAC', $4, 'active', $5, $6, '2026-10-01', '2026-12-31')
	`, prjID, tenantID, "Hệ thống Không gian Làm việc Số Hợp nhất LẠC 2.0",
		"Dự án trọng điểm nâng cấp và tích hợp toàn diện các phân hệ vận hành số cho doanh nghiệp.", userID, userName)
	if err != nil {
		return err
	}

	sprID := "spr-" + id.New()
	_, _ = s.db.Exec(ctx, `
		INSERT INTO meegle_sprints (id, tenant_id, project_id, name, goal, start_date, end_date, status)
		VALUES ($1, $2, $3, 'Sprint 42 — Hoàn thiện Trình chiếu, OKR & Quản lý Dự án', 'Bàn giao các phân hệ vận hành cốt lõi đúng tiến độ cam kết.', '2026-10-10', '2026-10-24', 'active')
	`, sprID, tenantID, prjID)

	t1 := "tsk-" + id.New()
	t2 := "tsk-" + id.New()
	t3 := "tsk-" + id.New()

	tags1, _ := json.Marshal([]string{"Backend", "Performance"})
	tags2, _ := json.Marshal([]string{"Frontend", "Kanban"})
	tags3, _ := json.Marshal([]string{"QA", "Release"})

	_, _ = s.db.Exec(ctx, `
		INSERT INTO meegle_tasks (id, tenant_id, project_id, sprint_id, title, description, status, priority, assignee_id, assignee_name, reporter_id, reporter_name, due_date, estimate_hours, logged_hours, position, tags)
		VALUES
			($1, $2, $3, $4, 'Tối ưu hóa độ trễ phản hồi API P95 dưới 120ms trên toàn hệ thống', 'Tối ưu truy vấn PostgreSQL và connection pool.', 'done', 'urgent', $5, $6, $5, $6, '2026-10-15', 16, 14, 1.0, $7),
			($8, $2, $3, $4, 'Xây dựng giao diện bảng Kanban tương tác cho phân hệ Quản lý Dự án Meegle', 'Hỗ trợ 4 cột trạng thái chuẩn, chuyển đổi linh hoạt giữa Kanban và Danh sách.', 'in_progress', 'high', $5, $6, $5, $6, '2026-10-18', 20, 12, 1.0, $9),
			($10, $2, $3, $4, 'Kiểm thử hồi quy tự động các module Chấm công, Phê duyệt, Khảo sát & Biên bản AI', 'Chạy pass 100% các bộ lint rules khắt khe và TypeScript compile sạch.', 'todo', 'medium', $5, $6, $5, $6, '2026-10-22', 10, 0, 1.0, $11)
	`, t1, tenantID, prjID, sprID, userID, userName, tags1, t2, tags2, t3, tags3)

	return nil
}

// Projects lists the projects userID owns or belongs to; all lists every project (admins).
func (s *store) Projects(ctx context.Context, tenantID, userID string, all bool, search string) ([]Project, error) {
	query := `
		SELECT p.id, p.tenant_id, p.name, p.key, p.description, p.icon, p.color, p.status,
		       p.owner_id, p.owner_name, p.start_date::text, p.target_date::text, p.created_at, p.updated_at,
		       COALESCE((SELECT COUNT(*) FROM meegle_tasks t WHERE t.project_id = p.id AND t.tenant_id = p.tenant_id), 0) AS task_count,
		       COALESCE((SELECT COUNT(*) FROM meegle_tasks t WHERE t.project_id = p.id AND t.tenant_id = p.tenant_id AND t.status = 'done'), 0) AS done_count
		FROM meegle_projects p
		WHERE p.tenant_id = $1
		  AND ($2 OR p.owner_id = $3 OR EXISTS (SELECT 1 FROM meegle_project_members m WHERE m.project_id = p.id AND m.user_id = $3))
	`
	args := []any{tenantID, all, userID}
	if search != "" {
		args = append(args, "%"+search+"%")
		query += ` AND (p.name ILIKE $4 OR p.key ILIKE $4 OR p.description ILIKE $4)`
	}
	query += ` ORDER BY p.updated_at DESC`

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Project
	for rows.Next() {
		var p Project
		if err := rows.Scan(
			&p.ID, &p.TenantID, &p.Name, &p.Key, &p.Description, &p.Icon, &p.Color, &p.Status,
			&p.OwnerID, &p.OwnerName, &p.StartDate, &p.TargetDate, &p.CreatedAt, &p.UpdatedAt,
			&p.TaskCount, &p.DoneCount,
		); err != nil {
			return nil, err
		}
		list = append(list, p)
	}
	if list == nil {
		list = []Project{}
	}
	return list, nil
}

func (s *store) ProjectByID(ctx context.Context, tenantID, id string) (*Project, error) {
	var p Project
	err := s.db.QueryRow(ctx, `
		SELECT p.id, p.tenant_id, p.name, p.key, p.description, p.icon, p.color, p.status,
		       p.owner_id, p.owner_name, p.start_date::text, p.target_date::text, p.created_at, p.updated_at,
		       COALESCE((SELECT COUNT(*) FROM meegle_tasks t WHERE t.project_id = p.id AND t.tenant_id = p.tenant_id), 0) AS task_count,
		       COALESCE((SELECT COUNT(*) FROM meegle_tasks t WHERE t.project_id = p.id AND t.tenant_id = p.tenant_id AND t.status = 'done'), 0) AS done_count
		FROM meegle_projects p
		WHERE p.tenant_id = $1 AND p.id = $2
	`, tenantID, id).Scan(
		&p.ID, &p.TenantID, &p.Name, &p.Key, &p.Description, &p.Icon, &p.Color, &p.Status,
		&p.OwnerID, &p.OwnerName, &p.StartDate, &p.TargetDate, &p.CreatedAt, &p.UpdatedAt,
		&p.TaskCount, &p.DoneCount,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound.WithMessage("Project not found")
		}
		return nil, err
	}
	return &p, nil
}

func (s *store) CreateProject(ctx context.Context, tenantID, userID, userName string, in CreateProjectInput) (*Project, error) {
	pid := "prj-" + id.New()
	icon := in.Icon
	if icon == "" {
		icon = "folder"
	}
	color := in.Color
	if color == "" {
		color = "#000000"
	}

	var p Project
	err := s.db.QueryRow(ctx, `
		INSERT INTO meegle_projects (id, tenant_id, name, key, description, icon, color, status, owner_id, owner_name, start_date, target_date)
		VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11)
		RETURNING id, tenant_id, name, key, description, icon, color, status, owner_id, owner_name, start_date::text, target_date::text, created_at, updated_at
	`, pid, tenantID, in.Name, in.Key, in.Description, icon, color, userID, userName, in.StartDate, in.TargetDate).Scan(
		&p.ID, &p.TenantID, &p.Name, &p.Key, &p.Description, &p.Icon, &p.Color, &p.Status,
		&p.OwnerID, &p.OwnerName, &p.StartDate, &p.TargetDate, &p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	p.TaskCount = 0
	p.DoneCount = 0
	return &p, nil
}

func (s *store) UpdateProject(ctx context.Context, tenantID, id string, in UpdateProjectInput) (*Project, error) {
	current, err := s.ProjectByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	name := current.Name
	if in.Name != nil {
		name = *in.Name
	}
	desc := current.Description
	if in.Description != nil {
		desc = *in.Description
	}
	status := current.Status
	if in.Status != nil {
		status = *in.Status
	}

	var p Project
	err = s.db.QueryRow(ctx, `
		UPDATE meegle_projects
		SET name = $1, description = $2, status = $3, start_date = $4, target_date = $5, updated_at = NOW()
		WHERE tenant_id = $6 AND id = $7
		RETURNING id, tenant_id, name, key, description, icon, color, status, owner_id, owner_name, start_date::text, target_date::text, created_at, updated_at
	`, name, desc, status, in.StartDate, in.TargetDate, tenantID, id).Scan(
		&p.ID, &p.TenantID, &p.Name, &p.Key, &p.Description, &p.Icon, &p.Color, &p.Status,
		&p.OwnerID, &p.OwnerName, &p.StartDate, &p.TargetDate, &p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	p.TaskCount = current.TaskCount
	p.DoneCount = current.DoneCount
	return &p, nil
}

func (s *store) DeleteProject(ctx context.Context, tenantID, id string) error {
	res, err := s.db.Exec(ctx, `DELETE FROM meegle_projects WHERE tenant_id = $1 AND id = $2`, tenantID, id)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return apperr.NotFound.WithMessage("Project not found")
	}
	return nil
}

func (s *store) Sprints(ctx context.Context, tenantID, projectID string) ([]Sprint, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, project_id, name, goal, start_date::text, end_date::text, status, created_at
		FROM meegle_sprints
		WHERE tenant_id = $1 AND project_id = $2
		ORDER BY created_at DESC
	`, tenantID, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Sprint
	for rows.Next() {
		var sp Sprint
		if err := rows.Scan(
			&sp.ID, &sp.TenantID, &sp.ProjectID, &sp.Name, &sp.Goal,
			&sp.StartDate, &sp.EndDate, &sp.Status, &sp.CreatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, sp)
	}
	if list == nil {
		list = []Sprint{}
	}
	return list, nil
}

func (s *store) CreateSprint(ctx context.Context, tenantID, projectID string, in CreateSprintInput) (*Sprint, error) {
	sid := "spr-" + id.New()
	var sp Sprint
	err := s.db.QueryRow(ctx, `
		INSERT INTO meegle_sprints (id, tenant_id, project_id, name, goal, start_date, end_date, status)
		VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')
		RETURNING id, tenant_id, project_id, name, goal, start_date::text, end_date::text, status, created_at
	`, sid, tenantID, projectID, in.Name, in.Goal, in.StartDate, in.EndDate).Scan(
		&sp.ID, &sp.TenantID, &sp.ProjectID, &sp.Name, &sp.Goal,
		&sp.StartDate, &sp.EndDate, &sp.Status, &sp.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &sp, nil
}

// taskCols lists a task row (alias t) plus its sub-task progress, in scanTask order.
const taskCols = `t.id, t.tenant_id, t.project_id, t.sprint_id, t.parent_task_id, t.title, t.description, t.status, t.priority,
		       t.assignee_id, t.assignee_name, t.assignee_avatar, t.reporter_id, t.reporter_name,
		       t.due_date::text, t.estimate_hours, t.logged_hours, t.position, t.attachments, t.tags, t.created_at, t.updated_at,
		       (SELECT count(*) FROM meegle_tasks c WHERE c.parent_task_id = t.id),
		       (SELECT count(*) FROM meegle_tasks c WHERE c.parent_task_id = t.id AND c.status = 'done')`

func scanTask(row pgx.Row, withProject bool) (*Task, error) {
	var t Task
	var attBytes, tagBytes []byte
	dest := []any{
		&t.ID, &t.TenantID, &t.ProjectID, &t.SprintID, &t.ParentTaskID, &t.Title, &t.Description, &t.Status, &t.Priority,
		&t.AssigneeID, &t.AssigneeName, &t.AssigneeAvatar, &t.ReporterID, &t.ReporterName,
		&t.DueDate, &t.EstimateHours, &t.LoggedHours, &t.Position, &attBytes, &tagBytes, &t.CreatedAt, &t.UpdatedAt,
		&t.SubtaskCount, &t.SubtaskDone,
	}
	if withProject {
		dest = append(dest, &t.ProjectName)
	}
	if err := row.Scan(dest...); err != nil {
		return nil, err
	}
	_ = json.Unmarshal(attBytes, &t.Attachments)
	if t.Attachments == nil {
		t.Attachments = []string{}
	}
	_ = json.Unmarshal(tagBytes, &t.Tags)
	if t.Tags == nil {
		t.Tags = []string{}
	}
	return &t, nil
}

// TaskFilter narrows a project's task list. ParentID "none" keeps top-level tasks only.
type TaskFilter struct {
	SprintID, Status, Priority, Search, ParentID string
}

func (s *store) Tasks(ctx context.Context, tenantID, projectID string, f TaskFilter) ([]Task, error) {
	query := `SELECT ` + taskCols + ` FROM meegle_tasks t WHERE t.tenant_id = $1 AND t.project_id = $2`
	args := []any{tenantID, projectID}
	add := func(cond string, v any) {
		args = append(args, v)
		query += ` AND ` + strings.ReplaceAll(cond, "?", "$"+itoa(len(args)))
	}
	if f.SprintID != "" {
		add(`t.sprint_id = ?`, f.SprintID)
	}
	if f.Status != "" {
		add(`t.status = ?`, f.Status)
	}
	if f.Priority != "" {
		add(`t.priority = ?`, f.Priority)
	}
	if f.Search != "" {
		add(`(t.title ILIKE ? OR t.description ILIKE ?)`, "%"+f.Search+"%")
	}
	switch f.ParentID {
	case "":
	case "none":
		query += ` AND t.parent_task_id IS NULL`
	default:
		add(`t.parent_task_id = ?`, f.ParentID)
	}
	query += ` ORDER BY t.position ASC, t.created_at DESC`
	return s.taskList(ctx, query, args, false)
}

func (s *store) taskList(ctx context.Context, query string, args []any, withProject bool) ([]Task, error) {
	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Task{}
	for rows.Next() {
		t, err := scanTask(rows, withProject)
		if err != nil {
			return nil, err
		}
		list = append(list, *t)
	}
	return list, rows.Err()
}

// MyTasks lists the open tasks assigned to userID in projects they can see, soonest due first.
func (s *store) MyTasks(ctx context.Context, tenantID, userID string, all bool, limit, offset int) ([]Task, error) {
	return s.taskList(ctx, `SELECT `+taskCols+`, p.name FROM meegle_tasks t JOIN meegle_projects p ON p.id = t.project_id
		WHERE t.tenant_id = $1 AND t.assignee_id = $2 AND t.status <> 'done'
		  AND ($3 OR p.owner_id = $2 OR EXISTS (SELECT 1 FROM meegle_project_members m WHERE m.project_id = p.id AND m.user_id = $2))
		ORDER BY t.due_date ASC NULLS LAST, t.created_at DESC LIMIT $4 OFFSET $5`,
		[]any{tenantID, userID, all, limit, offset}, true)
}

func (s *store) TaskByID(ctx context.Context, tenantID, id string) (*Task, error) {
	t, err := scanTask(s.db.QueryRow(ctx, `SELECT `+taskCols+` FROM meegle_tasks t WHERE t.tenant_id = $1 AND t.id = $2`, tenantID, id), false)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apperr.NotFound.WithMessage("Task not found")
	}
	return t, err
}

func (s *store) touchProject(ctx context.Context, tenantID, projectID string) {
	_, _ = s.db.Exec(ctx, `UPDATE meegle_projects SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, projectID)
}

func (s *store) CreateTask(ctx context.Context, tenantID, projectID, reporterID, reporterName string, in CreateTaskInput) (*Task, error) {
	tid := "tsk-" + id.New()
	st := in.Status
	if st == "" {
		st = "todo"
	}
	pr := in.Priority
	if pr == "" {
		pr = "medium"
	}
	tags := in.Tags
	if tags == nil {
		tags = []string{}
	}
	tagBytes, _ := json.Marshal(tags)

	var maxPos float64
	_ = s.db.QueryRow(ctx, `SELECT COALESCE(MAX(position), 0) FROM meegle_tasks WHERE tenant_id = $1 AND project_id = $2 AND status = $3`, tenantID, projectID, st).Scan(&maxPos)

	_, err := s.db.Exec(ctx, `
		INSERT INTO meegle_tasks (
			id, tenant_id, project_id, sprint_id, parent_task_id, title, description, status, priority,
			assignee_id, assignee_name, reporter_id, reporter_name, due_date, estimate_hours, position, tags
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
		tid, tenantID, projectID, in.SprintID, in.ParentTaskID, in.Title, in.Description, st, pr,
		in.AssigneeID, in.AssigneeName, reporterID, reporterName, in.DueDate, in.EstimateHours, maxPos+1.0, tagBytes)
	if err != nil {
		return nil, err
	}
	s.touchProject(ctx, tenantID, projectID)
	return s.TaskByID(ctx, tenantID, tid)
}

// orClear applies an optional patch: nil keeps cur, "" clears it.
func orClear(cur, in *string) *string {
	if in == nil {
		return cur
	}
	if *in == "" {
		return nil
	}
	return in
}

func (s *store) UpdateTask(ctx context.Context, tenantID string, current *Task, in UpdateTaskInput) (*Task, error) {
	title := current.Title
	if in.Title != nil {
		title = *in.Title
	}
	desc := current.Description
	if in.Description != nil {
		desc = *in.Description
	}
	st := current.Status
	if in.Status != nil {
		st = *in.Status
	}
	pr := current.Priority
	if in.Priority != nil {
		pr = *in.Priority
	}
	assignee := orClear(current.AssigneeID, in.AssigneeID)
	assigneeName := current.AssigneeName
	if in.AssigneeName != nil {
		assigneeName = *in.AssigneeName
	}
	if assignee == nil {
		assigneeName = ""
	}
	estHours := current.EstimateHours
	if in.EstimateHours != nil {
		estHours = *in.EstimateHours
	}
	logHours := current.LoggedHours
	if in.LoggedHours != nil {
		logHours = *in.LoggedHours
	}
	tags := current.Tags
	if in.Tags != nil {
		tags = in.Tags
	}
	tagBytes, _ := json.Marshal(tags)
	att := current.Attachments
	if in.Attachments != nil {
		att = in.Attachments
	}
	attBytes, _ := json.Marshal(att)

	_, err := s.db.Exec(ctx, `
		UPDATE meegle_tasks
		SET sprint_id = $1, title = $2, description = $3, status = $4, priority = $5,
		    assignee_id = $6, assignee_name = $7, due_date = $8, estimate_hours = $9,
		    logged_hours = $10, tags = $11, attachments = $12, updated_at = NOW()
		WHERE tenant_id = $13 AND id = $14`,
		orClear(current.SprintID, in.SprintID), title, desc, st, pr, assignee, assigneeName,
		orClear(current.DueDate, in.DueDate), estHours, logHours, tagBytes, attBytes, tenantID, current.ID)
	if err != nil {
		return nil, err
	}
	s.touchProject(ctx, tenantID, current.ProjectID)
	return s.TaskByID(ctx, tenantID, current.ID)
}

func (s *store) MoveTask(ctx context.Context, tenantID, id, status string, position float64) (*Task, error) {
	var projectID string
	err := s.db.QueryRow(ctx, `UPDATE meegle_tasks SET status = $1, position = $2, updated_at = NOW()
		WHERE tenant_id = $3 AND id = $4 RETURNING project_id`, status, position, tenantID, id).Scan(&projectID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apperr.NotFound.WithMessage("Task not found")
	}
	if err != nil {
		return nil, err
	}
	s.touchProject(ctx, tenantID, projectID)
	return s.TaskByID(ctx, tenantID, id)
}

// ── members ───────────────────────────────────────────────────────────────

func (s *store) Members(ctx context.Context, tenantID, projectID string) ([]ProjectMember, error) {
	rows, err := s.db.Query(ctx, `
		SELECT x.user_id, COALESCE(u.display_name, ''), x.is_owner FROM (
			SELECT owner_id AS user_id, true AS is_owner FROM meegle_projects WHERE tenant_id = $1 AND id = $2
			UNION
			SELECT user_id, false FROM meegle_project_members m
			 WHERE m.tenant_id = $1 AND m.project_id = $2
			   AND user_id <> (SELECT owner_id FROM meegle_projects WHERE id = $2)
		) x LEFT JOIN users u ON u.id = x.user_id
		ORDER BY x.is_owner DESC, u.display_name`, tenantID, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ProjectMember{}
	for rows.Next() {
		var m ProjectMember
		if err := rows.Scan(&m.UserID, &m.DisplayName, &m.IsOwner); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *store) AddMember(ctx context.Context, tenantID, projectID, userID string) error {
	_, err := s.db.Exec(ctx, `INSERT INTO meegle_project_members (project_id, tenant_id, user_id) VALUES ($1, $2, $3)
		ON CONFLICT DO NOTHING`, projectID, tenantID, userID)
	return err
}

func (s *store) RemoveMember(ctx context.Context, tenantID, projectID, userID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM meegle_project_members WHERE tenant_id = $1 AND project_id = $2 AND user_id = $3`,
		tenantID, projectID, userID)
	return err
}

// Audience is everyone whose open project screens should refresh: the owner, the members and the administrators.
func (s *store) Audience(ctx context.Context, tenantID, projectID string) []string {
	var ids []string
	_ = s.db.QueryRow(ctx, `SELECT ARRAY[p.owner_id] || ARRAY(SELECT user_id FROM meegle_project_members m WHERE m.project_id = p.id)
			|| ARRAY(SELECT user_id FROM memberships w WHERE w.tenant_id = p.tenant_id AND w.status = 'active' AND w.role IN ('OWNER', 'ADMIN'))
		FROM meegle_projects p WHERE p.tenant_id = $1 AND p.id = $2`, tenantID, projectID).Scan(&ids)
	return ids
}

func (s *store) DeleteTask(ctx context.Context, tenantID, id string) error {
	var projectID string
	err := s.db.QueryRow(ctx, `SELECT project_id FROM meegle_tasks WHERE tenant_id = $1 AND id = $2`, tenantID, id).Scan(&projectID)
	if err != nil {
		return apperr.NotFound.WithMessage("Task not found")
	}

	_, err = s.db.Exec(ctx, `DELETE FROM meegle_tasks WHERE tenant_id = $1 AND id = $2`, tenantID, id)
	if err != nil {
		return err
	}
	_, _ = s.db.Exec(ctx, `UPDATE meegle_projects SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, projectID)
	return nil
}

func (s *store) Comments(ctx context.Context, tenantID, taskID string) ([]TaskComment, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, task_id, user_id, user_name, user_avatar, comment, created_at
		FROM meegle_task_comments
		WHERE tenant_id = $1 AND task_id = $2
		ORDER BY created_at ASC
	`, tenantID, taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []TaskComment
	for rows.Next() {
		var c TaskComment
		if err := rows.Scan(&c.ID, &c.TenantID, &c.TaskID, &c.UserID, &c.UserName, &c.UserAvatar, &c.Comment, &c.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, c)
	}
	if list == nil {
		list = []TaskComment{}
	}
	return list, nil
}

func (s *store) CreateComment(ctx context.Context, tenantID, taskID, userID, userName, comment string) (*TaskComment, error) {
	cid := "cmt-" + id.New()
	var c TaskComment
	err := s.db.QueryRow(ctx, `
		INSERT INTO meegle_task_comments (id, tenant_id, task_id, user_id, user_name, comment)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, tenant_id, task_id, user_id, user_name, user_avatar, comment, created_at
	`, cid, tenantID, taskID, userID, userName, comment).Scan(
		&c.ID, &c.TenantID, &c.TaskID, &c.UserID, &c.UserName, &c.UserAvatar, &c.Comment, &c.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &c, nil
}

func itoa(i int) string {
	var b [16]byte
	pos := len(b)
	for i >= 10 {
		pos--
		b[pos] = byte('0' + (i % 10))
		i /= 10
	}
	pos--
	b[pos] = byte('0' + i)
	return string(b[pos:])
}
