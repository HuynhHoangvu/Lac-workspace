package approval

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
)

type Notifier interface {
	Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error
}

type Service struct {
	store  *store
	notify Notifier
}

func NewService(db *pgxpool.Pool, notify Notifier) *Service {
	return &Service{store: newStore(db), notify: notify}
}

func (s *Service) isAdmin(ctx context.Context) bool {
	t, _ := reqctx.TenantFrom(ctx)
	return t.Role == "OWNER" || t.Role == "ADMIN"
}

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

func (s *Service) Definitions(ctx context.Context) ([]Definition, error) {
	tid := reqctx.TenantID(ctx)
	if err := s.store.seedDefaultsIfEmpty(ctx, tid); err != nil {
		return nil, wrap(err)
	}
	defs, err := s.store.definitions(ctx, tid)
	return defs, wrap(err)
}

func (s *Service) CreateDefinition(ctx context.Context, in CreateDefinitionInput) (Definition, error) {
	if !s.isAdmin(ctx) {
		return Definition{}, apperr.Forbidden
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return Definition{}, apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	for _, a := range in.ApproverIDs {
		if err := tenantref.CheckMember(ctx, s.store.db, reqctx.TenantID(ctx), a); err != nil {
			return Definition{}, err
		}
	}
	d := Definition{
		ID:           id.New(),
		TenantID:     reqctx.TenantID(ctx),
		Name:         name,
		Description:  strings.TrimSpace(in.Description),
		Icon:         in.Icon,
		GroupName:    in.GroupName,
		FormSchema:   in.FormSchema,
		ApproverType: in.ApproverType,
		ApproverIDs:  in.ApproverIDs,
		Active:       true,
		CreatedAt:    time.Now(),
		UpdatedAt:    time.Now(),
	}
	if d.Icon == "" {
		d.Icon = "document"
	}
	if d.GroupName == "" {
		d.GroupName = "Chung"
	}
	if d.ApproverType == "" {
		d.ApproverType = "admin"
	}
	return d, wrap(s.store.insertDefinition(ctx, d))
}

func (s *Service) Requests(ctx context.Context, tab, status string) ([]Request, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	isAdmin := s.isAdmin(ctx)
	reqs, err := s.store.requests(ctx, tid, uid, status, tab, isAdmin)
	return reqs, wrap(err)
}

// RequestByID returns a request only to people who may see it: the applicant, a designated
// approver, or an admin. Everyone else gets NotFound (not Forbidden) so ids cannot be probed.
func (s *Service) RequestByID(ctx context.Context, requestID string) (Request, error) {
	r, err := s.loadRequest(ctx, requestID)
	if err != nil {
		return Request{}, err
	}
	if !s.canSee(ctx, r) {
		return Request{}, apperr.NotFound
	}
	return r, nil
}

func (s *Service) loadRequest(ctx context.Context, requestID string) (Request, error) {
	tid := reqctx.TenantID(ctx)
	r, err := s.store.requestByID(ctx, tid, requestID)
	if err != nil {
		return Request{}, wrap(err)
	}
	return r, nil
}

func (s *Service) isApprover(ctx context.Context, r Request) bool {
	def, err := s.store.definitionByID(ctx, reqctx.TenantID(ctx), r.DefinitionID)
	if err != nil {
		return false
	}
	uid := reqctx.UserID(ctx)
	for _, a := range def.ApproverIDs {
		if a == uid {
			return true
		}
	}
	return false
}

func (s *Service) canSee(ctx context.Context, r Request) bool {
	return s.isAdmin(ctx) || r.ApplicantID == reqctx.UserID(ctx) || s.isApprover(ctx, r)
}

func (s *Service) CreateRequest(ctx context.Context, in CreateRequestInput) (Request, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)

	def, err := s.store.definitionByID(ctx, tid, in.DefinitionID)
	if err != nil {
		return Request{}, wrap(err)
	}
	if !def.Active {
		return Request{}, apperr.Validation.WithFields(map[string]any{"definition_id": "inactive"})
	}

	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = def.Name
	}

	req := Request{
		ID:           id.New(),
		TenantID:     tid,
		DefinitionID: def.ID,
		ApplicantID:  uid,
		Title:        title,
		FormData:     in.FormData,
		Status:       "pending",
		CurrentStep:  1,
		CreatedAt:    time.Now(),
		UpdatedAt:    time.Now(),
	}

	if err := s.store.insertRequest(ctx, req); err != nil {
		return Request{}, wrap(err)
	}

	// Record submit action in timeline
	_ = s.store.insertTimeline(ctx, TimelineItem{
		ID:        id.New(),
		TenantID:  tid,
		RequestID: req.ID,
		ActorID:   uid,
		Action:    "submit",
		Comment:   "Đã gửi yêu cầu phê duyệt",
		CreatedAt: time.Now(),
	})

	// Send notifications to approvers if configured
	if s.notify != nil {
		approvers := def.ApproverIDs
		if len(approvers) > 0 {
			_ = s.notify.Notify(ctx, tid, approvers, "approval.req."+req.ID, "approval.requested",
				"Yêu cầu phê duyệt mới: "+req.Title,
				"Có yêu cầu mới cần bạn xem xét và phê duyệt.",
				req.ID, map[string]any{"request_id": req.ID, "definition_id": def.ID})
		}
	}

	return s.loadRequest(ctx, req.ID)
}

func (s *Service) Action(ctx context.Context, requestID string, in ActionInput) (Request, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	isAdmin := s.isAdmin(ctx)

	r, err := s.store.requestByID(ctx, tid, requestID)
	if err != nil {
		return Request{}, wrap(err)
	}
	if !s.canSee(ctx, r) {
		return Request{}, apperr.NotFound // hides the request from people with no stake in it
	}

	switch in.Action {
	case "cancel":
		if r.ApplicantID != uid && !isAdmin {
			return Request{}, apperr.Forbidden
		}
		if err := s.decide(ctx, tid, requestID, "cancelled"); err != nil {
			return Request{}, err
		}

	case "approve":
		if !isAdmin {
			def, _ := s.store.definitionByID(ctx, tid, r.DefinitionID)
			canApprove := false
			for _, approver := range def.ApproverIDs {
				if approver == uid {
					canApprove = true
					break
				}
			}
			if !canApprove {
				return Request{}, apperr.Forbidden
			}
		}
		if r.ApplicantID == uid { // separation of duties: nobody decides their own request
			return Request{}, apperr.Forbidden
		}
		if err := s.decide(ctx, tid, requestID, "approved"); err != nil {
			return Request{}, err
		}

		if s.notify != nil {
			_ = s.notify.Notify(ctx, tid, []string{r.ApplicantID}, "approval.done."+r.ID, "approval.approved",
				"Đơn đã được phê duyệt: "+r.Title,
				"Yêu cầu phê duyệt của bạn đã được chấp thuận.",
				r.ID, map[string]any{"request_id": r.ID})
		}

	case "reject":
		if !isAdmin {
			def, _ := s.store.definitionByID(ctx, tid, r.DefinitionID)
			canApprove := false
			for _, approver := range def.ApproverIDs {
				if approver == uid {
					canApprove = true
					break
				}
			}
			if !canApprove {
				return Request{}, apperr.Forbidden
			}
		}
		if r.ApplicantID == uid {
			return Request{}, apperr.Forbidden
		}
		if err := s.decide(ctx, tid, requestID, "rejected"); err != nil {
			return Request{}, err
		}

		if s.notify != nil {
			_ = s.notify.Notify(ctx, tid, []string{r.ApplicantID}, "approval.done."+r.ID, "approval.rejected",
				"Đơn đã bị từ chối: "+r.Title,
				"Yêu cầu phê duyệt của bạn đã bị từ chối."+condComment(in.Comment),
				r.ID, map[string]any{"request_id": r.ID})
		}

	case "comment":
		// Comment without changing status
	default:
		return Request{}, apperr.Validation.WithFields(map[string]any{"action": "invalid action"})
	}

	// Insert action into timeline
	_ = s.store.insertTimeline(ctx, TimelineItem{
		ID:        id.New(),
		TenantID:  tid,
		RequestID: requestID,
		ActorID:   uid,
		Action:    in.Action,
		Comment:   strings.TrimSpace(in.Comment),
		CreatedAt: time.Now(),
	})

	return s.loadRequest(ctx, requestID)
}

// decide moves a request out of pending exactly once. The status check lives in the UPDATE, so two
// people acting at the same moment cannot both succeed (the loser gets Conflict).
func (s *Service) decide(ctx context.Context, tid, requestID, status string) error {
	ok, err := s.store.transitionFromPending(ctx, tid, requestID, status)
	if err != nil {
		return wrap(err)
	}
	if !ok {
		return apperr.Conflict.WithCause(errors.New("request is no longer pending"))
	}
	return nil
}

func condComment(c string) string {
	c = strings.TrimSpace(c)
	if c != "" {
		return " Lý do: " + c
	}
	return ""
}
