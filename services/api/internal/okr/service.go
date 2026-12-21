package okr

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
)

type Service struct {
	store  *store
	db     *pgxpool.Pool
	notify Notifier
}

func NewService(db *pgxpool.Pool) *Service {
	return &Service{
		store: newStore(db),
		db:    db,
	}
}

// Everyone in the company reads OKRs; only the person in charge (or an admin) changes them. The
// owner of an objective also runs its key results.
const (
	objectiveOwner = `SELECT ARRAY[owner_id] FROM okr_objectives WHERE id = $1 AND tenant_id = $2`
	keyResultOwner = `SELECT ARRAY[k.owner_id, o.owner_id] FROM okr_key_results k
		JOIN okr_objectives o ON o.id = k.objective_id WHERE k.id = $1 AND o.tenant_id = $2`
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

func (s *Service) getUserInfo(ctx context.Context, userID string) (string, string) {
	var name, avatar string
	err := s.db.QueryRow(ctx, `SELECT COALESCE(display_name, 'Người dùng'), COALESCE(avatar_url, '') FROM users WHERE id = $1`, userID).Scan(&name, &avatar)
	if err != nil || name == "" {
		return "Người dùng", ""
	}
	return name, avatar
}

func (s *Service) ensureSeed(ctx context.Context) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	name, _ := s.getUserInfo(ctx, uid)
	_ = s.store.seedDefaultsIfEmpty(ctx, tid, uid, name)
}

func (s *Service) Cycles(ctx context.Context) ([]Cycle, error) {
	s.ensureSeed(ctx)
	tid := reqctx.TenantID(ctx)
	cycles, err := s.store.Cycles(ctx, tid)
	return cycles, wrap(err)
}

func (s *Service) CreateCycle(ctx context.Context, in CreateCycleInput) (*Cycle, error) {
	if err := ownership.RequireAdmin(ctx); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	if strings.TrimSpace(in.Title) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	if in.StartDate == "" || in.EndDate == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"dates": "required"})
	}
	c, err := s.store.CreateCycle(ctx, tid, in)
	return c, wrap(err)
}

func (s *Service) Objectives(ctx context.Context, cycleID, level, ownerID, search string) ([]Objective, error) {
	s.ensureSeed(ctx)
	tid := reqctx.TenantID(ctx)
	objs, err := s.store.Objectives(ctx, tid, cycleID, level, ownerID, search)
	return objs, wrap(err)
}

func (s *Service) AlignmentTree(ctx context.Context, cycleID string) ([]Objective, error) {
	s.ensureSeed(ctx)
	tid := reqctx.TenantID(ctx)
	all, err := s.store.Objectives(ctx, tid, cycleID, "", "", "")
	if err != nil {
		return nil, wrap(err)
	}

	byParent := make(map[string][]Objective)
	var roots []Objective

	for _, o := range all {
		if o.ParentID == nil || *o.ParentID == "" {
			roots = append(roots, o)
		} else {
			byParent[*o.ParentID] = append(byParent[*o.ParentID], o)
		}
	}

	var buildTree func(node *Objective)
	buildTree = func(node *Objective) {
		children, exists := byParent[node.ID]
		if exists {
			for i := range children {
				buildTree(&children[i])
			}
			node.Children = children
		} else {
			node.Children = []Objective{}
		}
	}

	for i := range roots {
		buildTree(&roots[i])
	}

	if roots == nil {
		roots = []Objective{}
	}
	return roots, nil
}

func (s *Service) ObjectiveByID(ctx context.Context, id string) (*Objective, error) {
	tid := reqctx.TenantID(ctx)
	obj, err := s.store.ObjectiveByID(ctx, tid, id)
	return obj, wrap(err)
}

func (s *Service) CreateObjective(ctx context.Context, in CreateObjectiveInput) (*Objective, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if strings.TrimSpace(in.Title) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	if err := tenantref.Check(ctx, s.db, tenantref.OKRCycles, tid, in.CycleID); err != nil {
		return nil, err
	}
	if err := tenantref.CheckOpt(ctx, s.db, tenantref.OKRObjectives, tid, in.ParentID); err != nil {
		return nil, err
	}
	if err := tenantref.CheckOpt(ctx, s.db, tenantref.Departments, tid, in.DepartmentID); err != nil {
		return nil, err
	}
	if err := tenantref.CheckMember(ctx, s.db, tid, in.OwnerID); err != nil {
		return nil, err
	}
	ownerID := in.OwnerID
	ownerName := in.OwnerName
	if ownerID == "" {
		ownerID = uid
	}
	if ownerName == "" {
		name, _ := s.getUserInfo(ctx, ownerID)
		ownerName = name
	}

	obj, err := s.store.CreateObjective(ctx, tid, ownerID, ownerName, in)
	return obj, wrap(err)
}

func (s *Service) UpdateObjective(ctx context.Context, id string, in UpdateObjectiveInput) (*Objective, error) {
	if err := ownership.Require(ctx, s.db, objectiveOwner, id); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	obj, err := s.store.UpdateObjective(ctx, tid, id, in)
	return obj, wrap(err)
}

func (s *Service) DeleteObjective(ctx context.Context, id string) error {
	if err := ownership.Require(ctx, s.db, objectiveOwner, id); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	err := s.store.DeleteObjective(ctx, tid, id)
	return wrap(err)
}

func (s *Service) CreateKeyResult(ctx context.Context, in CreateKeyResultInput) (*KeyResult, error) {
	if err := ownership.Require(ctx, s.db, objectiveOwner, in.ObjectiveID); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if strings.TrimSpace(in.Title) == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	if err := tenantref.Check(ctx, s.db, tenantref.OKRObjectives, tid, in.ObjectiveID); err != nil {
		return nil, err
	}
	if err := tenantref.CheckMember(ctx, s.db, tid, in.OwnerID); err != nil {
		return nil, err
	}
	ownerID := in.OwnerID
	ownerName := in.OwnerName
	if ownerID == "" {
		ownerID = uid
	}
	if ownerName == "" {
		name, _ := s.getUserInfo(ctx, ownerID)
		ownerName = name
	}

	kr, err := s.store.CreateKeyResult(ctx, tid, ownerID, ownerName, in)
	return kr, wrap(err)
}

func (s *Service) UpdateKeyResult(ctx context.Context, id string, in UpdateKeyResultInput) (*KeyResult, error) {
	if err := ownership.Require(ctx, s.db, keyResultOwner, id); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	kr, err := s.store.UpdateKeyResult(ctx, tid, id, in)
	return kr, wrap(err)
}

func (s *Service) DeleteKeyResult(ctx context.Context, id string) error {
	if err := ownership.Require(ctx, s.db, keyResultOwner, id); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	err := s.store.DeleteKeyResult(ctx, tid, id)
	return wrap(err)
}

func (s *Service) CreateCheckin(ctx context.Context, keyResultID string, in CreateCheckinInput) (*Checkin, error) {
	if err := ownership.Require(ctx, s.db, keyResultOwner, keyResultID); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	name, _ := s.getUserInfo(ctx, uid)

	chk, err := s.store.CreateCheckin(ctx, tid, keyResultID, uid, name, in)
	return chk, wrap(err)
}

func (s *Service) Checkins(ctx context.Context, keyResultID string) ([]Checkin, error) {
	tid := reqctx.TenantID(ctx)
	chks, err := s.store.CheckinsByKeyResult(ctx, tid, keyResultID)
	return chks, wrap(err)
}

func (s *Service) Stats(ctx context.Context, cycleID string) (*OkrStats, error) {
	s.ensureSeed(ctx)
	tid := reqctx.TenantID(ctx)
	st, err := s.store.Stats(ctx, tid, cycleID)
	return st, wrap(err)
}
