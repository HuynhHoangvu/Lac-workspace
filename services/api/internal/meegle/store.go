package meegle

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

type store struct {
	db *pgxpool.Pool
}

func newStore(db *pgxpool.Pool) *store {
	return &store{db: db}
}

func (s *store) seedDefaultsIfEmpty(ctx context.Context, tenantID, userID, userName string) error {
	var count int
	err := s.db.QueryRow(ctx, `SELECT count(*) FROM meegle_projects WHERE tenant_id = $1`, tenantID).Scan(&count)
	if err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	prjID := "prj-" + id.New()
	_, err = s.db.Exec(ctx, `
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

func (s *store) Projects(ctx context.Context, tenantID, search string) ([]Project, error) {
	query := `
		SELECT p.id, p.tenant_id, p.name, p.key, p.description, p.icon, p.color, p.status,
		       p.owner_id, p.owner_name, p.start_date::text, p.target_date::text, p.created_at, p.updated_at,
		       COALESCE((SELECT COUNT(*) FROM meegle_tasks t WHERE t.project_id = p.id AND t.tenant_id = p.tenant_id), 0) AS task_count,
		       COALESCE((SELECT COUNT(*) FROM meegle_tasks t WHERE t.project_id = p.id AND t.tenant_id = p.tenant_id AND t.status = 'done'), 0) AS done_count
		FROM meegle_projects p
		WHERE p.tenant_id = $1
	`
	args := []any{tenantID}
	if search != "" {
		args = append(args, "%"+search+"%")
		query += ` AND (p.name ILIKE $2 OR p.key ILIKE $2 OR p.description ILIKE $2)`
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

func (s *store) Tasks(ctx context.Context, tenantID, projectID, sprintID, status, priority, search string) ([]Task, error) {
	query := `
		SELECT id, tenant_id, project_id, sprint_id, title, description, status, priority,
		       assignee_id, assignee_name, assignee_avatar, reporter_id, reporter_name,
		       due_date::text, estimate_hours, logged_hours, position, attachments, tags, created_at, updated_at
		FROM meegle_tasks
		WHERE tenant_id = $1 AND project_id = $2
	`
	args := []any{tenantID, projectID}

	if sprintID != "" {
		args = append(args, sprintID)
		query += ` AND sprint_id = $` + itoa(len(args))
	}
	if status != "" {
		args = append(args, status)
		query += ` AND status = $` + itoa(len(args))
	}
	if priority != "" {
		args = append(args, priority)
		query += ` AND priority = $` + itoa(len(args))
	}
	if search != "" {
		args = append(args, "%"+search+"%")
		query += ` AND (title ILIKE $` + itoa(len(args)) + ` OR description ILIKE $` + itoa(len(args)) + `)`
	}

	query += ` ORDER BY position ASC, created_at DESC`

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Task
	for rows.Next() {
		var t Task
		var attBytes, tagBytes []byte
		if err := rows.Scan(
			&t.ID, &t.TenantID, &t.ProjectID, &t.SprintID, &t.Title, &t.Description, &t.Status, &t.Priority,
			&t.AssigneeID, &t.AssigneeName, &t.AssigneeAvatar, &t.ReporterID, &t.ReporterName,
			&t.DueDate, &t.EstimateHours, &t.LoggedHours, &t.Position, &attBytes, &tagBytes, &t.CreatedAt, &t.UpdatedAt,
		); err != nil {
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
		list = append(list, t)
	}
	if list == nil {
		list = []Task{}
	}
	return list, nil
}

func (s *store) TaskByID(ctx context.Context, tenantID, id string) (*Task, error) {
	var t Task
	var attBytes, tagBytes []byte
	err := s.db.QueryRow(ctx, `
		SELECT id, tenant_id, project_id, sprint_id, title, description, status, priority,
		       assignee_id, assignee_name, assignee_avatar, reporter_id, reporter_name,
		       due_date::text, estimate_hours, logged_hours, position, attachments, tags, created_at, updated_at
		FROM meegle_tasks
		WHERE tenant_id = $1 AND id = $2
	`, tenantID, id).Scan(
		&t.ID, &t.TenantID, &t.ProjectID, &t.SprintID, &t.Title, &t.Description, &t.Status, &t.Priority,
		&t.AssigneeID, &t.AssigneeName, &t.AssigneeAvatar, &t.ReporterID, &t.ReporterName,
		&t.DueDate, &t.EstimateHours, &t.LoggedHours, &t.Position, &attBytes, &tagBytes, &t.CreatedAt, &t.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound.WithMessage("Task not found")
		}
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

	var t Task
	var outAtt, outTag []byte
	err := s.db.QueryRow(ctx, `
		INSERT INTO meegle_tasks (
			id, tenant_id, project_id, sprint_id, title, description, status, priority,
			assignee_id, assignee_name, reporter_id, reporter_name, due_date, estimate_hours, position, tags
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7, $8,
			$9, $10, $11, $12, $13, $14, $15, $16
		)
		RETURNING id, tenant_id, project_id, sprint_id, title, description, status, priority,
		          assignee_id, assignee_name, assignee_avatar, reporter_id, reporter_name,
		          due_date::text, estimate_hours, logged_hours, position, attachments, tags, created_at, updated_at
	`, tid, tenantID, projectID, in.SprintID, in.Title, in.Description, st, pr,
		in.AssigneeID, in.AssigneeName, reporterID, reporterName, in.DueDate, in.EstimateHours, maxPos+1.0, tagBytes).Scan(
		&t.ID, &t.TenantID, &t.ProjectID, &t.SprintID, &t.Title, &t.Description, &t.Status, &t.Priority,
		&t.AssigneeID, &t.AssigneeName, &t.AssigneeAvatar, &t.ReporterID, &t.ReporterName,
		&t.DueDate, &t.EstimateHours, &t.LoggedHours, &t.Position, &outAtt, &outTag, &t.CreatedAt, &t.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	_ = json.Unmarshal(outAtt, &t.Attachments)
	_ = json.Unmarshal(outTag, &t.Tags)
	_, _ = s.db.Exec(ctx, `UPDATE meegle_projects SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, projectID)
	return &t, nil
}

func (s *store) UpdateTask(ctx context.Context, tenantID, id string, in UpdateTaskInput) (*Task, error) {
	current, err := s.TaskByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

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

	assigneeName := current.AssigneeName
	if in.AssigneeName != nil {
		assigneeName = *in.AssigneeName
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

	var t Task
	var outAtt, outTag []byte
	err = s.db.QueryRow(ctx, `
		UPDATE meegle_tasks
		SET sprint_id = $1, title = $2, description = $3, status = $4, priority = $5,
		    assignee_id = $6, assignee_name = $7, due_date = $8, estimate_hours = $9,
		    logged_hours = $10, tags = $11, attachments = $12, updated_at = NOW()
		WHERE tenant_id = $13 AND id = $14
		RETURNING id, tenant_id, project_id, sprint_id, title, description, status, priority,
		          assignee_id, assignee_name, assignee_avatar, reporter_id, reporter_name,
		          due_date::text, estimate_hours, logged_hours, position, attachments, tags, created_at, updated_at
	`, in.SprintID, title, desc, st, pr, in.AssigneeID, assigneeName, in.DueDate, estHours,
		logHours, tagBytes, attBytes, tenantID, id).Scan(
		&t.ID, &t.TenantID, &t.ProjectID, &t.SprintID, &t.Title, &t.Description, &t.Status, &t.Priority,
		&t.AssigneeID, &t.AssigneeName, &t.AssigneeAvatar, &t.ReporterID, &t.ReporterName,
		&t.DueDate, &t.EstimateHours, &t.LoggedHours, &t.Position, &outAtt, &outTag, &t.CreatedAt, &t.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	_ = json.Unmarshal(outAtt, &t.Attachments)
	_ = json.Unmarshal(outTag, &t.Tags)
	_, _ = s.db.Exec(ctx, `UPDATE meegle_projects SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, t.ProjectID)
	return &t, nil
}

func (s *store) MoveTask(ctx context.Context, tenantID, id, status string, position float64) (*Task, error) {
	var t Task
	var outAtt, outTag []byte
	err := s.db.QueryRow(ctx, `
		UPDATE meegle_tasks
		SET status = $1, position = $2, updated_at = NOW()
		WHERE tenant_id = $3 AND id = $4
		RETURNING id, tenant_id, project_id, sprint_id, title, description, status, priority,
		          assignee_id, assignee_name, assignee_avatar, reporter_id, reporter_name,
		          due_date::text, estimate_hours, logged_hours, position, attachments, tags, created_at, updated_at
	`, status, position, tenantID, id).Scan(
		&t.ID, &t.TenantID, &t.ProjectID, &t.SprintID, &t.Title, &t.Description, &t.Status, &t.Priority,
		&t.AssigneeID, &t.AssigneeName, &t.AssigneeAvatar, &t.ReporterID, &t.ReporterName,
		&t.DueDate, &t.EstimateHours, &t.LoggedHours, &t.Position, &outAtt, &outTag, &t.CreatedAt, &t.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(outAtt, &t.Attachments)
	_ = json.Unmarshal(outTag, &t.Tags)
	_, _ = s.db.Exec(ctx, `UPDATE meegle_projects SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, t.ProjectID)
	return &t, nil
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
