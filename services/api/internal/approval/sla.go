package approval

import (
	"context"
	"log/slog"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/reqctx"
)

func (s *Service) dueFor(d Definition, from time.Time) *time.Time {
	if d.SLAHours <= 0 {
		return nil
	}
	t := from.Add(time.Duration(d.SLAHours) * time.Hour)
	return &t
}

func markOverdue(r *Request) {
	r.Overdue = r.Status == "pending" && r.DueAt != nil && r.DueAt.Before(time.Now())
}

// ── overdue reminders and escalation ───────────────────────────────────────

// RunSLA reminds the approvers of a step that has waited past its deadline, once, and moves a
// step that stays unanswered for as long again up to the approvers' own leaders.
func (s *Service) RunSLA(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.SLAOnce(ctx, time.Now())
		}
	}
}

type slaRow struct{ tenantID, id string }

func (s *Service) slaRows(ctx context.Context, q string, now time.Time) []slaRow {
	// Runs with no tenant set, so RLS lets it see every workspace.
	rows, err := s.store.db.Query(ctx, q, now)
	if err != nil {
		slog.Warn("approval sla", "err", err)
		return nil
	}
	defer rows.Close()
	var out []slaRow
	for rows.Next() {
		var r slaRow
		if rows.Scan(&r.tenantID, &r.id) == nil {
			out = append(out, r)
		}
	}
	return out
}

func (s *Service) SLAOnce(ctx context.Context, now time.Time) {
	for _, row := range s.slaRows(ctx, `SELECT tenant_id, id FROM approval_requests
		WHERE status = 'pending' AND due_at < $1 AND reminded_at IS NULL ORDER BY due_at LIMIT 200`, now) {
		r, err := s.store.requestByID(ctx, row.tenantID, row.id)
		if err != nil || r.Status != "pending" || r.CurrentStep < 1 || r.CurrentStep > len(r.StepApprovers) {
			continue
		}
		tag, err := s.store.db.Exec(ctx, `UPDATE approval_requests SET reminded_at = $3 WHERE id = $1 AND tenant_id = $2 AND status = 'pending'
			AND current_step = $4 AND reminded_at IS NULL`, r.ID, r.TenantID, now, r.CurrentStep)
		if err != nil || tag.RowsAffected() != 1 {
			continue
		}
		_ = s.store.insertTimeline(ctx, TimelineItem{ID: id.New(), TenantID: r.TenantID, RequestID: r.ID, ActorID: r.ApplicantID,
			Action: "remind", Comment: "Hệ thống nhắc: đơn quá hạn xử lý", CreatedAt: now})
		if s.notify != nil {
			_ = s.notify.Notify(ctx, r.TenantID, r.StepApprovers[r.CurrentStep-1], "approval.overdue."+r.ID+"."+strconv.Itoa(r.CurrentStep),
				"approval.overdue", "Đơn quá hạn xử lý: "+r.Title, "Đơn của "+r.ApplicantName+" đã chờ quá thời hạn xử lý.", r.ID, map[string]any{"request_id": r.ID})
		}
		s.changed(ctx, r)
	}
	for _, row := range s.slaRows(ctx, `SELECT r.tenant_id, r.id FROM approval_requests r JOIN approval_definitions d ON d.id = r.definition_id
		WHERE r.status = 'pending' AND d.sla_hours > 0 AND r.reminded_at IS NOT NULL AND r.escalated_at IS NULL
		  AND r.due_at + make_interval(hours => d.sla_hours) < $1 ORDER BY r.due_at LIMIT 200`, now) {
		s.escalate(ctx, row, now)
	}
}

// escalate adds the leaders of the current approvers (admins when nobody leads them) to the step,
// and lets any one of them decide, so a request does not wait on a person who is away.
func (s *Service) escalate(ctx context.Context, row slaRow, now time.Time) {
	r, err := s.store.requestByID(ctx, row.tenantID, row.id)
	if err != nil || r.Status != "pending" || r.CurrentStep < 1 || r.CurrentStep > len(r.StepApprovers) {
		return
	}
	cur := r.StepApprovers[r.CurrentStep-1]
	var extra []string
	add := func(list []string) {
		for _, u := range list {
			if u != r.ApplicantID && !slices.Contains(cur, u) && !slices.Contains(extra, u) {
				extra = append(extra, u)
			}
		}
	}
	for _, a := range cur {
		if m, err := orgtree.ManagersOf(ctx, s.store.db, r.TenantID, a); err == nil {
			add(m)
		}
	}
	if len(extra) == 0 {
		if admins, err := orgtree.Admins(ctx, s.store.db, r.TenantID); err == nil {
			add(admins)
		}
	}
	steps := slices.Clone(r.StepApprovers)
	steps[r.CurrentStep-1] = append(slices.Clone(cur), extra...)
	modes := slices.Clone(r.StepModes)
	for len(modes) < len(steps) {
		modes = append(modes, "any")
	}
	modes[r.CurrentStep-1] = "any"
	tag, err := s.store.db.Exec(ctx, `UPDATE approval_requests SET step_approvers = $3, step_modes = $4, escalated_at = $5
		WHERE id = $1 AND tenant_id = $2 AND status = 'pending' AND current_step = $6 AND escalated_at IS NULL`,
		r.ID, r.TenantID, stepsJSON(steps), modesJSON(modes), now, r.CurrentStep)
	if err != nil || tag.RowsAffected() != 1 {
		return
	}
	r.StepApprovers = steps
	_ = s.store.insertTimeline(ctx, TimelineItem{ID: id.New(), TenantID: r.TenantID, RequestID: r.ID, ActorID: r.ApplicantID,
		Action: "escalate", Comment: "Hệ thống chuyển cấp: thêm cấp trên của người duyệt", CreatedAt: now})
	if s.notify != nil && len(extra) > 0 {
		_ = s.notify.Notify(ctx, r.TenantID, extra, "approval.escalate."+r.ID+"."+strconv.Itoa(r.CurrentStep), "approval.escalated",
			"Đơn chuyển lên bạn: "+r.Title, "Đơn của "+r.ApplicantName+" quá hạn ở cấp dưới, bạn có thể duyệt thay.", r.ID, map[string]any{"request_id": r.ID})
	}
	s.changed(ctx, r)
}

// ── cancelling or moving approved leave ────────────────────────────────────

// withdrawApproved takes back an approved leave that has not ended. It stops counting in the
// attendance sheet and the away list at once (both read only approved requests).
func (s *Service) withdrawApproved(ctx context.Context, r Request) error {
	def, err := s.store.definitionByID(ctx, r.TenantID, r.DefinitionID)
	if err != nil {
		return wrap(err)
	}
	if def.Kind != "leave" {
		return apperr.Conflict.WithMessage("Chỉ đơn nghỉ phép đã duyệt mới được hủy")
	}
	if end := toString(r.FormData["end_date"]); end < time.Now().In(vn()).Format("2006-01-02") {
		return apperr.Validation.WithFields(map[string]any{"end_date": "leave is over"})
	}
	tag, err := s.store.db.Exec(ctx, `UPDATE approval_requests SET status = 'cancelled', updated_at = now(), decided_at = now()
		WHERE id = $1 AND tenant_id = $2 AND status = 'approved'`, r.ID, r.TenantID)
	if err != nil {
		return wrap(err)
	}
	if tag.RowsAffected() != 1 {
		return apperr.Conflict.WithCause(errNotApproved)
	}
	if s.notify != nil {
		var who []string
		for _, st := range r.StepApprovers {
			who = append(who, st...)
		}
		_ = s.notify.Notify(ctx, r.TenantID, who, "approval.withdrawn."+r.ID, "approval.cancelled",
			"Đơn nghỉ đã hủy: "+r.Title, r.ApplicantName+" đã hủy đơn nghỉ đã được duyệt.", r.ID, map[string]any{"request_id": r.ID})
	}
	return nil
}

// ChangeLeave moves a leave to other dates. The new dates need approval again, so it is a new
// request; the old one is cancelled only once the new one exists.
func (s *Service) ChangeLeave(ctx context.Context, requestID, from, to string) (Request, error) {
	r, err := s.loadRequest(ctx, requestID)
	if err != nil {
		return Request{}, err
	}
	if r.ApplicantID != reqctx.UserID(ctx) {
		return Request{}, apperr.NotFound
	}
	if r.Status != "approved" && r.Status != "pending" {
		return Request{}, apperr.Conflict.WithMessage("Đơn này không còn đổi ngày được")
	}
	def, err := s.store.definitionByID(ctx, r.TenantID, r.DefinitionID)
	if err != nil {
		return Request{}, wrap(err)
	}
	if def.Kind != "leave" {
		return Request{}, apperr.Conflict.WithMessage("Chỉ đơn nghỉ phép mới đổi ngày được")
	}
	data := map[string]any{}
	for k, v := range r.FormData {
		data[k] = v
	}
	data["start_date"], data["end_date"] = from, to
	title := strings.TrimSuffix(r.Title, " (đổi ngày)") + " (đổi ngày)"
	next, err := s.CreateRequest(ctx, CreateRequestInput{DefinitionID: r.DefinitionID, Title: title, FormData: data})
	if err != nil {
		return Request{}, err
	}
	var cerr error
	if r.Status == "approved" {
		cerr = s.withdrawApproved(ctx, r)
	} else {
		cerr = s.decide(ctx, r.TenantID, r.ID, "cancelled")
	}
	if cerr != nil {
		_ = s.decide(ctx, next.TenantID, next.ID, "cancelled") // do not leave two requests for one leave
		return Request{}, cerr
	}
	_ = s.store.insertTimeline(ctx, TimelineItem{ID: id.New(), TenantID: r.TenantID, RequestID: r.ID, ActorID: r.ApplicantID,
		Action: "change", Comment: "Đổi sang " + from + " đến " + to, CreatedAt: time.Now()})
	s.changed(ctx, r)
	return next, nil
}

// ── processing-time report ─────────────────────────────────────────────────

type ReportRow struct {
	DefinitionID   string  `json:"definition_id"`
	Name           string  `json:"name"`
	Total          int     `json:"total"`
	Approved       int     `json:"approved"`
	Rejected       int     `json:"rejected"`
	Cancelled      int     `json:"cancelled"`
	Pending        int     `json:"pending"`
	Overdue        int     `json:"overdue"`
	Escalated      int     `json:"escalated"`
	AvgHours       float64 `json:"avg_hours"` // sent to approved or rejected
	LongestPending float64 `json:"longest_pending_hours"`
}

// Report counts requests sent between from and to (YYYY-MM-DD) per template. Admins and HR see
// everything; a head sees the requests of the people in their departments; others are refused.
func (s *Service) Report(ctx context.Context, from, to string) ([]ReportRow, error) {
	f, e1 := time.ParseInLocation("2006-01-02", from, vn())
	t, e2 := time.ParseInLocation("2006-01-02", to, vn())
	if e1 != nil || e2 != nil || t.Before(f) || t.Sub(f) > 366*24*time.Hour {
		return nil, apperr.Validation.WithFields(map[string]any{"to": "from and to are YYYY-MM-DD, at most a year apart"})
	}
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	all := s.isAdmin(ctx)
	var people []string
	if !all {
		if hr, err := orgtree.IsHR(ctx, s.store.db, tid, uid); err != nil {
			return nil, wrap(err)
		} else if hr {
			all = true
		} else if people, err = orgtree.ManagedUsers(ctx, s.store.db, tid, uid); err != nil {
			return nil, wrap(err)
		} else if len(people) == 0 {
			return nil, apperr.Forbidden
		}
	}
	rows, err := s.store.db.Query(ctx, `
		SELECT d.id, d.name, count(*),
		       count(*) FILTER (WHERE r.status = 'approved'), count(*) FILTER (WHERE r.status = 'rejected'),
		       count(*) FILTER (WHERE r.status = 'cancelled'), count(*) FILTER (WHERE r.status = 'pending'),
		       count(*) FILTER (WHERE r.status = 'pending' AND r.due_at < now()),
		       count(*) FILTER (WHERE r.escalated_at IS NOT NULL),
		       COALESCE(avg(extract(epoch FROM r.decided_at - r.created_at) / 3600) FILTER (WHERE r.status IN ('approved', 'rejected')), 0),
		       COALESCE(max(extract(epoch FROM now() - r.created_at) / 3600) FILTER (WHERE r.status = 'pending'), 0)
		FROM approval_requests r JOIN approval_definitions d ON d.id = r.definition_id
		WHERE r.tenant_id = $1 AND r.created_at >= $2 AND r.created_at < $3 AND ($4 OR r.applicant_id = ANY($5))
		GROUP BY d.id, d.name ORDER BY count(*) DESC, d.name`, tid, f, t.AddDate(0, 0, 1), all, people)
	if err != nil {
		return nil, wrap(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowToStructByPos[ReportRow])
	return out, wrap(err)
}

func vn() *time.Location {
	if l, err := time.LoadLocation("Asia/Ho_Chi_Minh"); err == nil {
		return l
	}
	return time.FixedZone("ICT", 7*3600)
}
