package approval

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
)

type Notifier interface {
	Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error
}

var errNotApproved = errors.New("request is no longer approved")

type Service struct {
	store  *store
	notify Notifier
	live   func(ctx context.Context, tenantID string, userIDs []string, topic string)
	bus    *events.Bus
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

// checkDefinition cleans a template and checks every named approver belongs to the workspace.
func (s *Service) checkDefinition(ctx context.Context, in *CreateDefinitionInput) error {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	tid := reqctx.TenantID(ctx)
	for _, a := range in.ApproverIDs {
		if err := tenantref.CheckMember(ctx, s.store.db, tid, a); err != nil {
			return err
		}
	}
	// Old clients send approver_type/approver_ids only.
	if len(in.Steps) == 0 && len(in.ApproverIDs) > 0 {
		in.Steps = []Step{{Type: "users", UserIDs: in.ApproverIDs}}
	}
	if len(in.Steps) == 0 {
		in.Steps = []Step{{Type: "manager"}}
	}
	for i, st := range in.Steps {
		bad := func(why string) error {
			return apperr.Validation.WithFields(map[string]any{"steps": "step " + strconv.Itoa(i+1) + ": " + why})
		}
		if st.Mode != "" && st.Mode != "any" && st.Mode != "all" {
			return bad("mode must be any or all")
		}
		if st.Level < 0 || st.Level > 5 {
			return bad("level 1 to 5")
		}
		if st.When != nil {
			for _, d := range st.When.DeptIDs {
				if err := tenantref.Check(ctx, s.store.db, tenantref.Departments, tid, d); err != nil {
					return bad("unknown department")
				}
			}
		}
		switch st.Type {
		case "manager", "hr", "admin":
		case "dept_head":
			if st.DeptID == "" || tenantref.Check(ctx, s.store.db, tenantref.Departments, tid, st.DeptID) != nil {
				return bad("pick a department")
			}
		case "users":
			if len(st.UserIDs) == 0 {
				return apperr.Validation.WithFields(map[string]any{"steps": "step " + strconv.Itoa(i+1) + " needs people"})
			}
			for _, u := range st.UserIDs {
				if err := tenantref.CheckMember(ctx, s.store.db, tid, u); err != nil {
					return err
				}
			}
		default:
			return bad("type must be manager, dept_head, hr, admin or users")
		}
	}
	for i, f := range in.FormSchema {
		if strings.TrimSpace(f.Label) == "" {
			return apperr.Validation.WithFields(map[string]any{"form_schema": "field " + strconv.Itoa(i+1) + " needs a label"})
		}
		if f.ID == "" {
			in.FormSchema[i].ID = "f" + strconv.Itoa(i+1)
		}
	}
	return nil
}

func (s *Service) CreateDefinition(ctx context.Context, in CreateDefinitionInput) (Definition, error) {
	if !s.isAdmin(ctx) {
		return Definition{}, apperr.Forbidden
	}
	if err := s.checkDefinition(ctx, &in); err != nil {
		return Definition{}, err
	}
	d := Definition{
		ID: id.New(), TenantID: reqctx.TenantID(ctx), Name: in.Name, Description: strings.TrimSpace(in.Description),
		Icon: in.Icon, GroupName: in.GroupName, Kind: in.Kind, FormSchema: in.FormSchema, Steps: in.Steps,
		ApproverType: "manager", ApproverIDs: in.ApproverIDs, Active: true, CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}
	if in.SLAHours != nil {
		d.SLAHours = *in.SLAHours
	}
	if d.Icon == "" {
		d.Icon = "document"
	}
	if d.GroupName == "" {
		d.GroupName = "Chung"
	}
	return d, wrap(s.store.insertDefinition(ctx, d))
}

// UpdateDefinition changes a template. Requests already sent keep the approvers fixed at sending.
func (s *Service) UpdateDefinition(ctx context.Context, defID string, in CreateDefinitionInput) (Definition, error) {
	if !s.isAdmin(ctx) {
		return Definition{}, apperr.Forbidden
	}
	d, err := s.store.definitionByID(ctx, reqctx.TenantID(ctx), defID)
	if err != nil {
		return Definition{}, wrap(err)
	}
	if err := s.checkDefinition(ctx, &in); err != nil {
		return Definition{}, err
	}
	d.Name, d.Description, d.GroupName, d.Kind, d.FormSchema, d.Steps = in.Name, strings.TrimSpace(in.Description), in.GroupName, in.Kind, in.FormSchema, in.Steps
	if in.Icon != "" {
		d.Icon = in.Icon
	}
	if in.SLAHours != nil {
		d.SLAHours = *in.SLAHours
	}
	if in.Active != nil {
		d.Active = *in.Active
	}
	if err := s.store.updateDefinition(ctx, d); err != nil {
		return Definition{}, wrap(err)
	}
	return s.store.definitionByID(ctx, d.TenantID, d.ID)
}

func (s *Service) Requests(ctx context.Context, tab, status string) ([]Request, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	reqs, err := s.store.requests(ctx, tid, uid, status, tab, s.isAdmin(ctx))
	if err != nil {
		return nil, wrap(err)
	}
	for i := range reqs {
		reqs[i].CanAct = s.canAct(ctx, reqs[i])
		markOverdue(&reqs[i])
	}
	return reqs, nil
}

// RequestByID returns a request only to people who may see it: the applicant, an approver of any
// step, someone standing in for one, or an admin. Everyone else gets NotFound so ids cannot be probed.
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
	r, err := s.store.requestByID(ctx, reqctx.TenantID(ctx), requestID)
	if err != nil {
		return Request{}, wrap(err)
	}
	r.CanAct = s.canAct(ctx, r)
	markOverdue(&r)
	return r, nil
}

// actingFor is the caller plus everyone whose approvals they stand in for today.
func (s *Service) actingFor(ctx context.Context) []string {
	uid := reqctx.UserID(ctx)
	others, _ := s.store.delegators(ctx, reqctx.TenantID(ctx), uid)
	return append(others, uid)
}

func (s *Service) canAct(ctx context.Context, r Request) bool {
	if r.Status != "pending" || r.ApplicantID == reqctx.UserID(ctx) || r.CurrentStep < 1 || r.CurrentStep > len(r.StepApprovers) {
		return false
	}
	step := r.StepApprovers[r.CurrentStep-1]
	mine := s.covers(ctx, step)
	if len(mine) == 0 {
		return false
	}
	if s.mode(r) == "all" { // still has someone of their own to agree for
		voted, _ := s.store.votes(ctx, r.TenantID, r.ID, r.CurrentStep)
		return slices.ContainsFunc(mine, func(u string) bool { return !slices.Contains(voted, u) })
	}
	return true
}

// covers: the approvers of a step the caller answers for (themselves, or those they stand in for).
func (s *Service) covers(ctx context.Context, step []string) []string {
	out := []string{}
	for _, u := range s.actingFor(ctx) {
		if slices.Contains(step, u) {
			out = append(out, u)
		}
	}
	return out
}

func (s *Service) mode(r Request) string {
	if r.CurrentStep >= 1 && r.CurrentStep <= len(r.StepModes) {
		return r.StepModes[r.CurrentStep-1]
	}
	return "any"
}

func (s *Service) canSee(ctx context.Context, r Request) bool {
	if s.isAdmin(ctx) || r.ApplicantID == reqctx.UserID(ctx) {
		return true
	}
	me := s.actingFor(ctx)
	for _, step := range r.StepApprovers {
		for _, u := range me {
			if slices.Contains(step, u) {
				return true
			}
		}
	}
	return false
}

// resolveSteps fixes the people of each step when a request is sent. A step with nobody left
// (no head, or only the sender) goes to the admins; a step whose condition is not met is skipped.
func (s *Service) resolveSteps(ctx context.Context, def Definition, applicant string, form map[string]any) ([][]string, []string, error) {
	tid, db := reqctx.TenantID(ctx), s.store.db
	steps := def.Steps
	if len(steps) == 0 {
		steps = []Step{{Type: "manager"}}
		if len(def.ApproverIDs) > 0 {
			steps = []Step{{Type: "users", UserIDs: def.ApproverIDs}}
		}
	}
	out, modes := [][]string{}, []string{}
	for _, st := range steps {
		if st.When != nil && st.When.Field != "" && number(form[st.When.Field]) < st.When.Min {
			continue
		}
		if st.When != nil && len(st.When.DeptIDs) > 0 {
			in, err := orgtree.InDepartments(ctx, db, tid, applicant, st.When.DeptIDs)
			if err != nil {
				return nil, nil, err
			}
			if !in {
				continue
			}
		}
		var people []string
		var err error
		switch st.Type {
		case "manager":
			people, err = orgtree.ManagersAt(ctx, db, tid, applicant, st.Level)
		case "dept_head":
			people, err = orgtree.DeptHeads(ctx, db, tid, st.DeptID)
		case "hr":
			people, err = orgtree.HRUsers(ctx, db, tid)
		case "users":
			people = st.UserIDs
		}
		if err != nil {
			return nil, nil, err
		}
		people = without(people, applicant)
		if len(people) == 0 {
			admins, err := orgtree.Admins(ctx, db, tid)
			if err != nil {
				return nil, nil, err
			}
			people = without(admins, applicant)
		}
		mode := "any"
		if st.Mode == "all" && len(people) > 1 {
			mode = "all"
		}
		if len(people) > 0 && (len(out) == 0 || !slices.Equal(out[len(out)-1], people)) {
			out, modes = append(out, people), append(modes, mode)
		}
	}
	return out, modes, nil
}

func without(list []string, drop string) []string {
	out := []string{}
	for _, v := range list {
		if v != drop && !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}

func number(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case string:
		f, _ := strconv.ParseFloat(strings.ReplaceAll(strings.ReplaceAll(x, ".", ""), ",", ""), 64)
		return f
	}
	return 0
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
	for _, f := range def.FormSchema {
		if f.Required && strings.TrimSpace(toString(in.FormData[f.ID])) == "" {
			return Request{}, apperr.Validation.WithFields(map[string]any{f.ID: "required"})
		}
	}
	if def.Kind == "leave" {
		from, to := toString(in.FormData["start_date"]), toString(in.FormData["end_date"])
		if _, err := time.Parse("2006-01-02", from); err != nil || to < from {
			return Request{}, apperr.Validation.WithFields(map[string]any{"end_date": "must be on or after start_date"})
		}
	}
	steps, modes, err := s.resolveSteps(ctx, def, uid, in.FormData)
	if err != nil {
		return Request{}, wrap(err)
	}

	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = def.Name
	}
	req := Request{
		ID: id.New(), TenantID: tid, DefinitionID: def.ID, ApplicantID: uid, Title: title, FormData: in.FormData,
		Status: "pending", CurrentStep: 1, StepApprovers: steps, StepModes: modes, CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}
	if len(steps) == 0 { // nobody but the sender could decide: a one-person workspace
		req.Status = "approved"
		now := time.Now()
		req.DecidedAt = &now
	} else {
		req.DueAt = s.dueFor(def, req.CreatedAt)
	}
	if err := s.store.insertRequest(ctx, req); err != nil {
		return Request{}, wrap(err)
	}
	_ = s.store.insertTimeline(ctx, TimelineItem{
		ID: id.New(), TenantID: tid, RequestID: req.ID, ActorID: uid, Action: "submit",
		Comment: "Đã gửi yêu cầu phê duyệt", CreatedAt: time.Now(),
	})
	if len(steps) > 0 {
		s.notifyStep(ctx, req, 1)
	}
	s.changed(ctx, req)
	return s.loadRequest(ctx, req.ID)
}

func toString(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case nil:
		return ""
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	}
	return "x"
}

func (s *Service) notifyStep(ctx context.Context, r Request, step int) {
	if s.notify == nil || step > len(r.StepApprovers) {
		return
	}
	body := "Có đơn mới cần bạn xem và duyệt."
	if len(r.StepApprovers) > 1 {
		body = "Đơn đang chờ bạn duyệt ở bước " + strconv.Itoa(step) + "/" + strconv.Itoa(len(r.StepApprovers)) + "."
	}
	_ = s.notify.Notify(ctx, r.TenantID, r.StepApprovers[step-1], "approval.req."+r.ID+"."+strconv.Itoa(step), "approval.requested",
		"Đơn cần duyệt: "+r.Title, body, r.ID, map[string]any{"request_id": r.ID})
}

func (s *Service) Action(ctx context.Context, requestID string, in ActionInput) (Request, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)

	r, err := s.loadRequest(ctx, requestID)
	if err != nil {
		return Request{}, err
	}
	if !s.canSee(ctx, r) {
		return Request{}, apperr.NotFound // hides the request from people with no stake in it
	}

	switch in.Action {
	case "cancel":
		if r.ApplicantID != uid && !s.isAdmin(ctx) {
			return Request{}, apperr.Forbidden
		}
		if r.Status == "approved" {
			if err := s.withdrawApproved(ctx, r); err != nil {
				return Request{}, err
			}
		} else if err := s.decide(ctx, tid, requestID, "cancelled"); err != nil {
			return Request{}, err
		}

	case "approve":
		if r.Status == "pending" && !r.CanAct {
			return Request{}, apperr.Forbidden // nobody decides their own request, nor a step that is not theirs
		}
		if s.mode(r) == "all" {
			moved, err := s.store.vote(ctx, tid, requestID, r.CurrentStep, len(r.StepApprovers),
				s.covers(ctx, r.StepApprovers[r.CurrentStep-1]), r.StepApprovers[r.CurrentStep-1])
			if err != nil {
				return Request{}, wrap(err)
			}
			if moved && r.CurrentStep < len(r.StepApprovers) {
				r.CurrentStep++
				s.notifyStep(ctx, r, r.CurrentStep)
			} else if moved {
				s.tell(ctx, r, "approval.approved", "Đơn đã được duyệt: "+r.Title, "Đơn của bạn đã được duyệt."+condComment(in.Comment))
			}
		} else if r.CurrentStep < len(r.StepApprovers) {
			ok, err := s.store.advance(ctx, tid, requestID, r.CurrentStep)
			if err != nil {
				return Request{}, wrap(err)
			}
			if !ok {
				return Request{}, apperr.Conflict.WithCause(errors.New("request moved on"))
			}
			r.CurrentStep++
			s.notifyStep(ctx, r, r.CurrentStep)
		} else {
			if err := s.decide(ctx, tid, requestID, "approved"); err != nil {
				return Request{}, err
			}
			s.tell(ctx, r, "approval.approved", "Đơn đã được duyệt: "+r.Title, "Đơn của bạn đã được duyệt."+condComment(in.Comment))
		}

	case "reject":
		if r.Status == "pending" && !r.CanAct {
			return Request{}, apperr.Forbidden
		}
		if err := s.decide(ctx, tid, requestID, "rejected"); err != nil {
			return Request{}, err
		}
		s.tell(ctx, r, "approval.rejected", "Đơn bị từ chối: "+r.Title, "Đơn của bạn bị từ chối."+condComment(in.Comment))

	case "comment":
	default:
		return Request{}, apperr.Validation.WithFields(map[string]any{"action": "invalid action"})
	}

	_ = s.store.insertTimeline(ctx, TimelineItem{
		ID: id.New(), TenantID: tid, RequestID: requestID, ActorID: uid, Action: in.Action,
		Comment: strings.TrimSpace(in.Comment), CreatedAt: time.Now(),
	})
	s.changed(ctx, r)
	return s.loadRequest(ctx, requestID)
}

func (s *Service) tell(ctx context.Context, r Request, typ, title, body string) {
	if s.notify != nil {
		_ = s.notify.Notify(ctx, r.TenantID, []string{r.ApplicantID}, "approval.done."+r.ID, typ, title, body, r.ID,
			map[string]any{"request_id": r.ID})
	}
	if s.bus != nil { // approval.approved / approval.rejected, for automations
		s.bus.Publish(ctx, events.Event{
			Type: typ, TenantID: r.TenantID,
			Actor:    events.Actor{ID: reqctx.UserID(ctx), Kind: "user"},
			Resource: events.Resource{Type: "approval_request", ID: r.ID},
			Payload: map[string]any{
				"id": r.ID, "title": r.Title, "definition_name": r.DefinitionName,
				"applicant_id": r.ApplicantID, "applicant_name": r.ApplicantName, "form_data": r.FormData,
			},
		})
	}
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

// ── standing in while away ─────────────────────────────────────────────────

func (s *Service) Delegations(ctx context.Context) ([]Delegation, error) {
	d, err := s.store.delegations(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx))
	return d, wrap(err)
}

func (s *Service) CreateDelegation(ctx context.Context, in DelegationInput) (Delegation, error) {
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	from, err1 := time.Parse("2006-01-02", in.FromDate)
	to, err2 := time.Parse("2006-01-02", in.ToDate)
	if err1 != nil || err2 != nil || to.Before(from) || to.Sub(from) > 366*24*time.Hour {
		return Delegation{}, apperr.Validation.WithFields(map[string]any{"to_date": "on or after from_date, at most a year"})
	}
	if in.DelegateID == uid {
		return Delegation{}, apperr.Validation.WithFields(map[string]any{"delegate_id": "someone else"})
	}
	if err := tenantref.CheckMember(ctx, s.store.db, tid, in.DelegateID); err != nil {
		return Delegation{}, err
	}
	d := Delegation{ID: id.New(), UserID: uid, DelegateID: in.DelegateID, FromDate: in.FromDate, ToDate: in.ToDate}
	if err := s.store.insertDelegation(ctx, tid, d); err != nil {
		return Delegation{}, wrap(err)
	}
	if s.notify != nil {
		_ = s.notify.Notify(ctx, tid, []string{d.DelegateID}, "approval.delegate."+d.ID, "approval.delegated",
			"Bạn được nhờ duyệt thay", "Từ "+d.FromDate+" đến "+d.ToDate+", đơn gửi tới người nhờ sẽ hiện ở mục Cần tôi duyệt của bạn.", "", nil)
	}
	return d, nil
}

func (s *Service) DeleteDelegation(ctx context.Context, delegationID string) error {
	return wrap(s.store.deleteDelegation(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), delegationID))
}

// changed refreshes the open screens of everyone with a stake in the request: the sender, every
// approver, whoever stands in for them today, and the admins (the "Tất cả" tab).
func (s *Service) changed(ctx context.Context, r Request) {
	if s.live == nil {
		return
	}
	people := []string{r.ApplicantID}
	for _, step := range r.StepApprovers {
		people = append(people, step...)
	}
	if subs, err := s.store.standIns(ctx, r.TenantID, people); err == nil {
		people = append(people, subs...)
	}
	if admins, err := orgtree.Admins(ctx, s.store.db, r.TenantID); err == nil {
		people = append(people, admins...)
	}
	s.live(ctx, r.TenantID, people, "approval")
	// Approved or taken-back leave changes who is away: every open home and calendar should hear.
	if r.Status == "approved" || r.Status == "cancelled" {
		var kind string
		if s.store.db.QueryRow(ctx, `SELECT kind FROM approval_definitions WHERE id = $1`, r.DefinitionID).Scan(&kind) == nil && kind == "leave" {
			if all, err := s.store.activeMembers(ctx, r.TenantID); err == nil {
				s.live(ctx, r.TenantID, all, "attendance")
			}
		}
	}
}
