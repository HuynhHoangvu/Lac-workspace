package meegle

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/fileaccess"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
)

// Notifier delivers an inbox note (notifications service, wired in app).
type Notifier interface {
	Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error
}

type Service struct {
	store  *store
	db     *pgxpool.Pool
	notify Notifier
	live   func(ctx context.Context, tenantID string, userIDs []string, topic string)
}

func NewService(db *pgxpool.Pool) *Service {
	return &Service{
		store: newStore(db),
		db:    db,
	}
}

const (
	projectOwner = `SELECT ARRAY[owner_id] FROM meegle_projects WHERE id = $1 AND tenant_id = $2`
	// People who may open a project and its tasks: the owner and the members (admins pass in ownership.Require).
	projectPeople = `SELECT ARRAY[p.owner_id] || ARRAY(SELECT user_id FROM meegle_project_members m WHERE m.project_id = p.id)
		FROM meegle_projects p WHERE p.id = $1 AND p.tenant_id = $2`
	taskPeople = `SELECT ARRAY[p.owner_id] || ARRAY(SELECT user_id FROM meegle_project_members m WHERE m.project_id = p.id)
		FROM meegle_tasks t JOIN meegle_projects p ON p.id = t.project_id WHERE t.id = $1 AND t.tenant_id = $2`
	// A task may be deleted by whoever reported it or runs the project.
	taskOwners = `SELECT ARRAY[t.reporter_id, p.owner_id] FROM meegle_tasks t
		JOIN meegle_projects p ON p.id = t.project_id WHERE t.id = $1 AND t.tenant_id = $2`
)

func wrap(err error) error {
	if err == nil {
		return nil
	}
	var ae *apperr.Error
	if errors.As(err, &ae) {
		return err
	}
	return apperr.Internal.WithCause(err)
}

func (s *Service) getUserInfo(ctx context.Context, userID string) string {
	var name string
	err := s.db.QueryRow(ctx, `SELECT COALESCE(display_name, 'Người dùng') FROM users WHERE id = $1`, userID).Scan(&name)
	if err != nil || name == "" {
		return "Người dùng"
	}
	return name
}

func (s *Service) ensureSeed(ctx context.Context) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	name := s.getUserInfo(ctx, uid)
	_ = s.store.seedDefaultsIfEmpty(ctx, tid, uid, name)
}

func isAdmin(ctx context.Context) bool {
	return ownership.RequireAdmin(ctx) == nil
}

func (s *Service) Projects(ctx context.Context, search string) ([]Project, error) {
	s.ensureSeed(ctx)
	projects, err := s.store.Projects(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), isAdmin(ctx), search)
	return projects, wrap(err)
}

func (s *Service) ProjectByID(ctx context.Context, id string) (*Project, error) {
	if err := ownership.Require(ctx, s.db, projectPeople, id); err != nil {
		return nil, err
	}
	p, err := s.store.ProjectByID(ctx, reqctx.TenantID(ctx), id)
	return p, wrap(err)
}

func (s *Service) CreateProject(ctx context.Context, in CreateProjectInput) (*Project, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if strings.TrimSpace(in.Name) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	if strings.TrimSpace(in.Key) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"key": "required"})
	}
	name := s.getUserInfo(ctx, uid)
	p, err := s.store.CreateProject(ctx, tid, uid, name, in)
	return p, wrap(err)
}

func (s *Service) UpdateProject(ctx context.Context, id string, in UpdateProjectInput) (*Project, error) {
	if err := ownership.Require(ctx, s.db, projectOwner, id); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	p, err := s.store.UpdateProject(ctx, tid, id, in)
	if err == nil {
		s.changed(ctx, id)
	}
	return p, wrap(err)
}

func (s *Service) DeleteProject(ctx context.Context, id string) error {
	if err := ownership.Require(ctx, s.db, projectOwner, id); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	people := s.store.Audience(ctx, tid, id)
	if err := s.store.DeleteProject(ctx, tid, id); err != nil {
		return wrap(err)
	}
	if s.live != nil {
		s.live(ctx, tid, people, "meegle")
	}
	return nil
}

// ── members ───────────────────────────────────────────────────────────────

func (s *Service) Members(ctx context.Context, projectID string) ([]ProjectMember, error) {
	if err := ownership.Require(ctx, s.db, projectPeople, projectID); err != nil {
		return nil, err
	}
	m, err := s.store.Members(ctx, reqctx.TenantID(ctx), projectID)
	return m, wrap(err)
}

// AddMember and RemoveMember are for the project owner and admins.
func (s *Service) AddMember(ctx context.Context, projectID, userID string) error {
	if err := ownership.Require(ctx, s.db, projectOwner, projectID); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	if err := tenantref.CheckMember(ctx, s.db, tid, userID); err != nil {
		return err
	}
	if err := s.store.AddMember(ctx, tid, projectID, userID); err != nil {
		return wrap(err)
	}
	s.changed(ctx, projectID)
	return nil
}

func (s *Service) RemoveMember(ctx context.Context, projectID, userID string) error {
	if err := ownership.Require(ctx, s.db, projectOwner, projectID); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	people := s.store.Audience(ctx, tid, projectID)
	if err := s.store.RemoveMember(ctx, tid, projectID, userID); err != nil {
		return wrap(err)
	}
	if s.live != nil {
		s.live(ctx, tid, people, "meegle")
	}
	return nil
}

// ── sprints ───────────────────────────────────────────────────────────────

func (s *Service) Sprints(ctx context.Context, projectID string) ([]Sprint, error) {
	if err := ownership.Require(ctx, s.db, projectPeople, projectID); err != nil {
		return nil, err
	}
	sprints, err := s.store.Sprints(ctx, reqctx.TenantID(ctx), projectID)
	return sprints, wrap(err)
}

func (s *Service) CreateSprint(ctx context.Context, projectID string, in CreateSprintInput) (*Sprint, error) {
	tid := reqctx.TenantID(ctx)
	if strings.TrimSpace(in.Name) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	if err := ownership.Require(ctx, s.db, projectPeople, projectID); err != nil {
		return nil, err
	}
	sp, err := s.store.CreateSprint(ctx, tid, projectID, in)
	if err == nil {
		s.changed(ctx, projectID)
	}
	return sp, wrap(err)
}

// ── tasks ─────────────────────────────────────────────────────────────────

func (s *Service) Tasks(ctx context.Context, projectID string, f TaskFilter) ([]Task, error) {
	if err := ownership.Require(ctx, s.db, projectPeople, projectID); err != nil {
		return nil, err
	}
	tasks, err := s.store.Tasks(ctx, reqctx.TenantID(ctx), projectID, f)
	return tasks, wrap(err)
}

// MyTasks is the caller's open work across every project they can see.
func (s *Service) MyTasks(ctx context.Context, limit, offset int) ([]Task, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}
	tasks, err := s.store.MyTasks(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), isAdmin(ctx), limit, offset)
	return tasks, wrap(err)
}

func (s *Service) TaskByID(ctx context.Context, id string) (*Task, error) {
	if err := ownership.Require(ctx, s.db, taskPeople, id); err != nil {
		return nil, err
	}
	task, err := s.store.TaskByID(ctx, reqctx.TenantID(ctx), id)
	return task, wrap(err)
}

// checkParent allows sub-tasks one level deep, inside the same project.
func (s *Service) checkParent(ctx context.Context, projectID string, parentID *string) error {
	if parentID == nil || *parentID == "" {
		return nil
	}
	var topLevel bool
	err := s.db.QueryRow(ctx, `SELECT parent_task_id IS NULL FROM meegle_tasks WHERE id = $1 AND tenant_id = $2 AND project_id = $3`,
		*parentID, reqctx.TenantID(ctx), projectID).Scan(&topLevel)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.Validation.WithFields(map[string]any{"parent_task_id": "not a task of this project"})
	}
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if !topLevel {
		return apperr.Validation.WithFields(map[string]any{"parent_task_id": "a sub-task cannot have sub-tasks"})
	}
	return nil
}

func (s *Service) CreateTask(ctx context.Context, projectID string, in CreateTaskInput) (*Task, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if strings.TrimSpace(in.Title) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	if err := ownership.Require(ctx, s.db, projectPeople, projectID); err != nil {
		return nil, err
	}
	if err := tenantref.CheckOpt(ctx, s.db, tenantref.MeegleSprints, tid, in.SprintID); err != nil {
		return nil, err
	}
	if in.AssigneeID != nil && *in.AssigneeID == "" {
		in.AssigneeID = nil
	}
	if err := tenantref.CheckMemberOpt(ctx, s.db, tid, in.AssigneeID); err != nil {
		return nil, err
	}
	if err := s.checkParent(ctx, projectID, in.ParentTaskID); err != nil {
		return nil, err
	}
	if in.DueDate != nil && *in.DueDate == "" {
		in.DueDate = nil
	}
	if in.AssigneeID != nil {
		in.AssigneeName = s.getUserInfo(ctx, *in.AssigneeID)
	}
	task, err := s.store.CreateTask(ctx, tid, projectID, uid, s.getUserInfo(ctx, uid), in)
	if err != nil {
		return nil, wrap(err)
	}
	s.afterWrite(ctx, nil, task)
	return task, nil
}

func (s *Service) UpdateTask(ctx context.Context, id string, in UpdateTaskInput) (*Task, error) {
	tid := reqctx.TenantID(ctx)
	if err := ownership.Require(ctx, s.db, taskPeople, id); err != nil {
		return nil, err
	}
	if err := tenantref.CheckOpt(ctx, s.db, tenantref.MeegleSprints, tid, in.SprintID); err != nil {
		return nil, err
	}
	if in.AssigneeID != nil && *in.AssigneeID != "" {
		if err := tenantref.CheckMember(ctx, s.db, tid, *in.AssigneeID); err != nil {
			return nil, err
		}
		name := s.getUserInfo(ctx, *in.AssigneeID)
		in.AssigneeName = &name
	}
	if err := fileaccess.Check(ctx, s.db, in.Attachments...); err != nil {
		return nil, err
	}
	before, err := s.store.TaskByID(ctx, tid, id)
	if err != nil {
		return nil, wrap(err)
	}
	task, err := s.store.UpdateTask(ctx, tid, before, in)
	if err != nil {
		return nil, wrap(err)
	}
	s.afterWrite(ctx, before, task)
	return task, nil
}

func (s *Service) MoveTask(ctx context.Context, id string, in MoveTaskInput) (*Task, error) {
	if err := ownership.Require(ctx, s.db, taskPeople, id); err != nil {
		return nil, err
	}
	task, err := s.store.MoveTask(ctx, reqctx.TenantID(ctx), id, in.Status, in.Position)
	if err != nil {
		return nil, wrap(err)
	}
	s.changed(ctx, task.ProjectID)
	return task, nil
}

func (s *Service) DeleteTask(ctx context.Context, id string) error {
	if err := ownership.Require(ctx, s.db, taskOwners, id); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	task, err := s.store.TaskByID(ctx, tid, id)
	if err != nil {
		return wrap(err)
	}
	if err := s.store.DeleteTask(ctx, tid, id); err != nil {
		return wrap(err)
	}
	s.changed(ctx, task.ProjectID)
	return nil
}

// afterWrite makes the assignee a project member, tells them about new work or a moved due date,
// and refreshes the members' open screens.
func (s *Service) afterWrite(ctx context.Context, before, after *Task) {
	tid := reqctx.TenantID(ctx)
	if after.AssigneeID != nil {
		_ = s.store.AddMember(ctx, tid, after.ProjectID, *after.AssigneeID)
	}
	if typ, title := assigneeNews(before, after, reqctx.UserID(ctx)); typ != "" && s.notify != nil {
		body := after.Title
		if after.DueDate != nil {
			due := *after.DueDate
			if d, err := time.Parse(time.DateOnly, due); err == nil {
				due = d.Format("02/01/2006")
			}
			body += " · hạn " + due
		}
		key := fmt.Sprintf("%s:%s:%d", typ, after.ID, time.Now().UnixNano())
		_ = s.notify.Notify(ctx, tid, []string{*after.AssigneeID}, key, typ, title, body, after.ID,
			map[string]any{"project_id": after.ProjectID})
	}
	s.changed(ctx, after.ProjectID)
}

// assigneeNews says what, if anything, the assignee should hear: a new assignment, or a changed due
// date on work they already had. Nobody hears about their own change.
func assigneeNews(before, after *Task, actor string) (typ, title string) {
	if after.AssigneeID == nil || *after.AssigneeID == actor {
		return "", ""
	}
	if before == nil || before.AssigneeID == nil || *before.AssigneeID != *after.AssigneeID {
		return "meegle.assigned", "Bạn được giao việc"
	}
	if strOr(before.DueDate) != strOr(after.DueDate) {
		return "meegle.due_changed", "Hạn việc đã đổi"
	}
	return "", ""
}

func strOr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func (s *Service) changed(ctx context.Context, projectID string) {
	if s.live == nil {
		return
	}
	tid := reqctx.TenantID(ctx)
	s.live(ctx, tid, s.store.Audience(ctx, tid, projectID), "meegle")
}

func (s *Service) Comments(ctx context.Context, taskID string) ([]TaskComment, error) {
	if err := ownership.Require(ctx, s.db, taskPeople, taskID); err != nil {
		return nil, err
	}
	comments, err := s.store.Comments(ctx, reqctx.TenantID(ctx), taskID)
	return comments, wrap(err)
}

func (s *Service) CreateComment(ctx context.Context, taskID string, in CreateCommentInput) (*TaskComment, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	comment := strings.TrimSpace(in.Comment)
	if comment == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"comment": "required"})
	}
	if err := ownership.Require(ctx, s.db, taskPeople, taskID); err != nil {
		return nil, err
	}
	name := s.getUserInfo(ctx, uid)
	c, err := s.store.CreateComment(ctx, tid, taskID, uid, name, comment)
	return c, wrap(err)
}
