package meegle

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/fileaccess"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
)

type Service struct {
	store *store
	db    *pgxpool.Pool
}

func NewService(db *pgxpool.Pool) *Service {
	return &Service{
		store: newStore(db),
		db:    db,
	}
}

const (
	projectOwner = `SELECT ARRAY[owner_id] FROM meegle_projects WHERE id = $1 AND tenant_id = $2`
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

func (s *Service) Projects(ctx context.Context, search string) ([]Project, error) {
	s.ensureSeed(ctx)
	tid := reqctx.TenantID(ctx)
	projects, err := s.store.Projects(ctx, tid, search)
	return projects, wrap(err)
}

func (s *Service) ProjectByID(ctx context.Context, id string) (*Project, error) {
	tid := reqctx.TenantID(ctx)
	p, err := s.store.ProjectByID(ctx, tid, id)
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
	return p, wrap(err)
}

func (s *Service) DeleteProject(ctx context.Context, id string) error {
	if err := ownership.Require(ctx, s.db, projectOwner, id); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	err := s.store.DeleteProject(ctx, tid, id)
	return wrap(err)
}

func (s *Service) Sprints(ctx context.Context, projectID string) ([]Sprint, error) {
	tid := reqctx.TenantID(ctx)
	sprints, err := s.store.Sprints(ctx, tid, projectID)
	return sprints, wrap(err)
}

func (s *Service) CreateSprint(ctx context.Context, projectID string, in CreateSprintInput) (*Sprint, error) {
	tid := reqctx.TenantID(ctx)
	if strings.TrimSpace(in.Name) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	if err := tenantref.Check(ctx, s.db, tenantref.MeegleProjects, tid, projectID); err != nil {
		return nil, err
	}
	sp, err := s.store.CreateSprint(ctx, tid, projectID, in)
	return sp, wrap(err)
}

func (s *Service) Tasks(ctx context.Context, projectID, sprintID, status, priority, search string) ([]Task, error) {
	tid := reqctx.TenantID(ctx)
	tasks, err := s.store.Tasks(ctx, tid, projectID, sprintID, status, priority, search)
	return tasks, wrap(err)
}

func (s *Service) TaskByID(ctx context.Context, id string) (*Task, error) {
	tid := reqctx.TenantID(ctx)
	task, err := s.store.TaskByID(ctx, tid, id)
	return task, wrap(err)
}

func (s *Service) CreateTask(ctx context.Context, projectID string, in CreateTaskInput) (*Task, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if strings.TrimSpace(in.Title) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	if err := tenantref.Check(ctx, s.db, tenantref.MeegleProjects, tid, projectID); err != nil {
		return nil, err
	}
	if err := tenantref.CheckOpt(ctx, s.db, tenantref.MeegleSprints, tid, in.SprintID); err != nil {
		return nil, err
	}
	if err := tenantref.CheckMemberOpt(ctx, s.db, tid, in.AssigneeID); err != nil {
		return nil, err
	}
	name := s.getUserInfo(ctx, uid)
	task, err := s.store.CreateTask(ctx, tid, projectID, uid, name, in)
	return task, wrap(err)
}

func (s *Service) UpdateTask(ctx context.Context, id string, in UpdateTaskInput) (*Task, error) {
	tid := reqctx.TenantID(ctx)
	if err := tenantref.CheckOpt(ctx, s.db, tenantref.MeegleSprints, tid, in.SprintID); err != nil {
		return nil, err
	}
	if err := tenantref.CheckMemberOpt(ctx, s.db, tid, in.AssigneeID); err != nil {
		return nil, err
	}
	if err := fileaccess.Check(ctx, s.db, in.Attachments...); err != nil {
		return nil, err
	}
	task, err := s.store.UpdateTask(ctx, tid, id, in)
	return task, wrap(err)
}

func (s *Service) MoveTask(ctx context.Context, id string, in MoveTaskInput) (*Task, error) {
	tid := reqctx.TenantID(ctx)
	task, err := s.store.MoveTask(ctx, tid, id, in.Status, in.Position)
	return task, wrap(err)
}

func (s *Service) DeleteTask(ctx context.Context, id string) error {
	if err := ownership.Require(ctx, s.db, taskOwners, id); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	err := s.store.DeleteTask(ctx, tid, id)
	return wrap(err)
}

func (s *Service) Comments(ctx context.Context, taskID string) ([]TaskComment, error) {
	tid := reqctx.TenantID(ctx)
	comments, err := s.store.Comments(ctx, tid, taskID)
	return comments, wrap(err)
}

func (s *Service) CreateComment(ctx context.Context, taskID string, in CreateCommentInput) (*TaskComment, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	comment := strings.TrimSpace(in.Comment)
	if comment == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"comment": "required"})
	}
	if err := tenantref.Check(ctx, s.db, tenantref.MeegleTasks, tid, taskID); err != nil {
		return nil, err
	}
	name := s.getUserInfo(ctx, uid)
	c, err := s.store.CreateComment(ctx, tid, taskID, uid, name, comment)
	return c, wrap(err)
}
