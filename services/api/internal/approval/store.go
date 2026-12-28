package approval

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"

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

func (s *store) definitions(ctx context.Context, tenantID string) ([]Definition, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, name, description, icon, group_name, form_schema, approver_type, approver_ids, active, created_at, updated_at, steps, kind, sla_hours
		FROM approval_definitions
		WHERE tenant_id = $1 AND active = true
		ORDER BY group_name, name
	`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Definition, 0)
	for rows.Next() {
		d, err := scanDef(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *store) definitionByID(ctx context.Context, tenantID, id string) (Definition, error) {
	d, err := scanDef(s.db.QueryRow(ctx, `
		SELECT id, tenant_id, name, description, icon, group_name, form_schema, approver_type, approver_ids, active, created_at, updated_at, steps, kind, sla_hours
		FROM approval_definitions
		WHERE tenant_id = $1 AND id = $2
	`, tenantID, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return Definition{}, apperr.NotFound
	}
	return d, err
}

func scanDef(row pgx.Row) (Definition, error) {
	var d Definition
	var schema, steps []byte
	err := row.Scan(&d.ID, &d.TenantID, &d.Name, &d.Description, &d.Icon, &d.GroupName, &schema, &d.ApproverType, &d.ApproverIDs, &d.Active, &d.CreatedAt, &d.UpdatedAt, &steps, &d.Kind, &d.SLAHours)
	if err != nil {
		return Definition{}, err
	}
	_ = json.Unmarshal(schema, &d.FormSchema)
	_ = json.Unmarshal(steps, &d.Steps)
	if d.Steps == nil {
		d.Steps = []Step{}
	}
	return d, nil
}

func (s *store) updateDefinition(ctx context.Context, d Definition) error {
	schema, _ := json.Marshal(d.FormSchema)
	steps, _ := json.Marshal(d.Steps)
	tag, err := s.db.Exec(ctx, `
		UPDATE approval_definitions SET name=$3, description=$4, icon=$5, group_name=$6, form_schema=$7,
		       steps=$8, kind=$9, active=$10, sla_hours=$11, updated_at=now()
		WHERE id=$1 AND tenant_id=$2`, d.ID, d.TenantID, d.Name, d.Description, d.Icon, d.GroupName, schema, steps, d.Kind, d.Active, d.SLAHours)
	if err == nil && tag.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return err
}

func (s *store) insertDefinition(ctx context.Context, d Definition) error {
	schemaBytes, err := json.Marshal(d.FormSchema)
	if err != nil {
		schemaBytes = []byte("[]")
	}
	steps, _ := json.Marshal(d.Steps)
	if d.ApproverIDs == nil {
		d.ApproverIDs = []string{}
	}
	_, err = s.db.Exec(ctx, `
		INSERT INTO approval_definitions (id, tenant_id, name, description, icon, group_name, form_schema, approver_type, approver_ids, active, created_at, updated_at, steps, kind, sla_hours)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
	`, d.ID, d.TenantID, d.Name, d.Description, d.Icon, d.GroupName, schemaBytes, d.ApproverType, d.ApproverIDs, d.Active, d.CreatedAt, d.UpdatedAt, steps, d.Kind, d.SLAHours)
	return err
}

func (s *store) seedDefaultsIfEmpty(ctx context.Context, tenantID string) error {
	return pglock.SeedOnce(ctx, s.db, "approval_definitions", tenantID, func(tx pglock.DB) error {
		return (&store{db: tx}).seedDefaults(ctx, tenantID)
	})
}

func (s *store) seedDefaults(ctx context.Context, tenantID string) error {
	defaults := []Definition{
		{
			ID:           id.New(),
			TenantID:     tenantID,
			Name:         "Xin nghỉ phép",
			Kind:         "leave",
			Description:  "Đề xuất nghỉ phép năm, nghỉ ốm hoặc việc riêng",
			Icon:         "calendar",
			GroupName:    "Nghỉ phép",
			ApproverType: "admin",
			ApproverIDs:  []string{},
			Active:       true,
			FormSchema: []FormField{
				{ID: "leave_type", Label: "Loại nghỉ", Type: "select", Required: true, Options: []string{"Nghỉ phép năm", "Nghỉ ốm / Khám bệnh", "Nghỉ không lương", "Việc riêng có lương"}},
				{ID: "start_date", Label: "Ngày bắt đầu", Type: "date", Required: true},
				{ID: "end_date", Label: "Ngày kết thúc", Type: "date", Required: true},
				{ID: "reason", Label: "Lý do xin nghỉ", Type: "textarea", Required: true, Placeholder: "Mô tả lý do nghỉ phép..."},
			},
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
		},
		{
			ID:           id.New(),
			TenantID:     tenantID,
			Name:         "Đề xuất thanh toán / Tạm ứng",
			Description:  "Yêu cầu thanh toán chi phí công tác, mua sắm hoặc hoàn ứng",
			Icon:         "currency",
			GroupName:    "Tài chính",
			ApproverType: "admin",
			ApproverIDs:  []string{},
			Active:       true,
			FormSchema: []FormField{
				{ID: "amount", Label: "Số tiền (VNĐ)", Type: "number", Required: true, Placeholder: "Ví dụ: 1500000"},
				{ID: "expense_type", Label: "Khoản mục", Type: "select", Required: true, Options: []string{"Tiếp khách", "Công tác phí", "Thiết bị & Văn phòng phẩm", "Chi phí đào tạo", "Khác"}},
				{ID: "description", Label: "Chi tiết khoản chi", Type: "textarea", Required: true, Placeholder: "Mô tả chi tiết mục đích chi..."},
			},
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
		},
		{
			ID:           id.New(),
			TenantID:     tenantID,
			Name:         "Cấp phát thiết bị",
			Description:  "Yêu cầu cấp laptop, màn hình hoặc trang thiết bị làm việc",
			Icon:         "laptop",
			GroupName:    "Thiết bị",
			ApproverType: "admin",
			ApproverIDs:  []string{},
			Active:       true,
			FormSchema: []FormField{
				{ID: "device_type", Label: "Loại thiết bị", Type: "select", Required: true, Options: []string{"Laptop / Máy tính", "Màn hình làm việc", "Bàn phím & Chuột", "Tai nghe", "Khác"}},
				{ID: "purpose", Label: "Mục đích sử dụng", Type: "textarea", Required: true, Placeholder: "Lý do và nhu cầu cấp thiết bị..."},
			},
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
		},
		{
			ID:           id.New(),
			TenantID:     tenantID,
			Name:         "Đề xuất chung",
			Description:  "Gửi đề xuất, kiến nghị hoặc sáng kiến tới ban quản trị",
			Icon:         "lightbulb",
			GroupName:    "Chung",
			ApproverType: "admin",
			ApproverIDs:  []string{},
			Active:       true,
			FormSchema: []FormField{
				{ID: "content", Label: "Nội dung đề xuất", Type: "textarea", Required: true, Placeholder: "Chi tiết nội dung đề xuất..."},
			},
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
		},
	}

	defaults = append(defaults,
		Definition{
			ID: id.New(), TenantID: tenantID, Name: "Đề nghị mua sắm", Description: "Mua thiết bị, vật tư hoặc dịch vụ; trên 5 triệu cần thêm quản trị duyệt",
			Icon: "cart", GroupName: "Mua sắm", ApproverType: "admin", ApproverIDs: []string{}, Active: true, SLAHours: 48,
			FormSchema: []FormField{
				{ID: "item", Label: "Hàng hóa, dịch vụ cần mua", Type: "text", Required: true},
				{ID: "quantity", Label: "Số lượng", Type: "number", Required: true},
				{ID: "amount", Label: "Tổng chi phí dự kiến (VNĐ)", Type: "number", Required: true},
				{ID: "supplier", Label: "Nhà cung cấp đề xuất", Type: "text"},
				{ID: "reason", Label: "Lý do mua", Type: "textarea", Required: true},
			},
			Steps:     []Step{{Type: "manager"}, {Type: "admin", When: &Condition{Field: "amount", Min: 5000000}}},
			CreatedAt: time.Now(), UpdatedAt: time.Now(),
		},
		Definition{
			ID: id.New(), TenantID: tenantID, Name: "Đăng ký công tác", Description: "Đi công tác trong nước hoặc nước ngoài",
			Icon: "plane", GroupName: "Hành chính", ApproverType: "admin", ApproverIDs: []string{}, Active: true, SLAHours: 24,
			FormSchema: []FormField{
				{ID: "destination", Label: "Địa điểm công tác", Type: "text", Required: true},
				{ID: "start_date", Label: "Từ ngày", Type: "date", Required: true},
				{ID: "end_date", Label: "Đến ngày", Type: "date", Required: true},
				{ID: "objective", Label: "Mục tiêu chuyến công tác", Type: "textarea", Required: true},
				{ID: "budget", Label: "Kinh phí dự kiến (VNĐ)", Type: "number"},
			},
			CreatedAt: time.Now(), UpdatedAt: time.Now(),
		},
	)
	for _, d := range defaults {
		if d.SLAHours == 0 {
			d.SLAHours = 48
		}
		if len(d.Steps) == 0 {
			d.Steps = []Step{{Type: "manager"}}
		}
		if err := s.insertDefinition(ctx, d); err != nil {
			return err
		}
	}
	return nil
}

func (s *store) insertRequest(ctx context.Context, r Request) error {
	dataBytes, err := json.Marshal(r.FormData)
	if err != nil {
		dataBytes = []byte("{}")
	}
	_, err = s.db.Exec(ctx, `
		INSERT INTO approval_requests (id, tenant_id, definition_id, applicant_id, title, form_data, status, current_step, created_at, updated_at, step_approvers, step_modes, due_at, decided_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
	`, r.ID, r.TenantID, r.DefinitionID, r.ApplicantID, r.Title, dataBytes, r.Status, r.CurrentStep, r.CreatedAt, r.UpdatedAt, stepsJSON(r.StepApprovers), modesJSON(r.StepModes), r.DueAt, r.DecidedAt)
	return err
}

func (s *store) requestByID(ctx context.Context, tenantID, id string) (Request, error) {
	var r Request
	var dataBytes, stepBytes, modeBytes []byte
	err := s.db.QueryRow(ctx, `
		SELECT req.id, req.tenant_id, req.definition_id, def.name, req.applicant_id, COALESCE(u.display_name, req.applicant_id),
		       req.title, req.form_data, req.status, req.current_step, req.created_at, req.updated_at, req.step_approvers, req.step_modes, req.due_at, req.decided_at
		FROM approval_requests req
		JOIN approval_definitions def ON def.id = req.definition_id
		JOIN users u ON u.id = req.applicant_id
		WHERE req.tenant_id = $1 AND req.id = $2
	`, tenantID, id).Scan(&r.ID, &r.TenantID, &r.DefinitionID, &r.DefinitionName, &r.ApplicantID, &r.ApplicantName,
		&r.Title, &dataBytes, &r.Status, &r.CurrentStep, &r.CreatedAt, &r.UpdatedAt, &stepBytes, &modeBytes, &r.DueAt, &r.DecidedAt)
	_ = json.Unmarshal(stepBytes, &r.StepApprovers)
	_ = json.Unmarshal(modeBytes, &r.StepModes)
	if errors.Is(err, pgx.ErrNoRows) {
		return Request{}, apperr.NotFound
	}
	if err != nil {
		return Request{}, err
	}
	_ = json.Unmarshal(dataBytes, &r.FormData)

	timeline, err := s.timelineForRequest(ctx, tenantID, id)
	if err == nil {
		r.Timeline = timeline
	}
	return r, nil
}

func (s *store) requests(ctx context.Context, tenantID, applicantID string, status string, tab string, isAdmin bool) ([]Request, error) {
	query := `
		SELECT req.id, req.tenant_id, req.definition_id, def.name, req.applicant_id, COALESCE(u.display_name, req.applicant_id),
		       req.title, req.form_data, req.status, req.current_step, req.created_at, req.updated_at, req.step_approvers, req.step_modes, req.due_at, req.decided_at
		FROM approval_requests req
		JOIN approval_definitions def ON def.id = req.definition_id
		JOIN users u ON u.id = req.applicant_id
		WHERE req.tenant_id = $1
	`
	args := []any{tenantID}

	if tab == "mine" {
		args = append(args, applicantID)
		query += ` AND req.applicant_id = $` + strconv.Itoa(len(args))
	} else if tab == "pending" || tab == "to_review" {
		// Waiting at a step where the user (or someone they stand in for today) decides.
		args = append(args, applicantID)
		n := strconv.Itoa(len(args))
		query += ` AND req.status = 'pending' AND (req.step_approvers->(req.current_step-1) ? $` + n + `
			OR EXISTS (SELECT 1 FROM approval_delegations dl WHERE dl.tenant_id = req.tenant_id AND dl.delegate_id = $` + n + `
			           AND (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN dl.from_date AND dl.to_date
			           AND req.step_approvers->(req.current_step-1) ? dl.user_id))`
	} else if !isAdmin {
		// Normal members in all view only see their own
		args = append(args, applicantID)
		query += ` AND req.applicant_id = $` + strconv.Itoa(len(args))
	}

	if status != "" {
		args = append(args, status)
		query += ` AND req.status = $` + strconv.Itoa(len(args))
	}

	query += ` ORDER BY req.created_at DESC LIMIT 100`

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]Request, 0)
	for rows.Next() {
		var r Request
		var dataBytes, stepBytes, modeBytes []byte
		if err := rows.Scan(&r.ID, &r.TenantID, &r.DefinitionID, &r.DefinitionName, &r.ApplicantID, &r.ApplicantName,
			&r.Title, &dataBytes, &r.Status, &r.CurrentStep, &r.CreatedAt, &r.UpdatedAt, &stepBytes, &modeBytes, &r.DueAt, &r.DecidedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(stepBytes, &r.StepApprovers)
		_ = json.Unmarshal(modeBytes, &r.StepModes)
		_ = json.Unmarshal(dataBytes, &r.FormData)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *store) insertTimeline(ctx context.Context, item TimelineItem) error {
	_, err := s.db.Exec(ctx, `
		INSERT INTO approval_timeline (id, tenant_id, request_id, actor_id, action, comment, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
	`, item.ID, item.TenantID, item.RequestID, item.ActorID, item.Action, item.Comment, item.CreatedAt)
	return err
}

// advance moves a pending request from step cur to cur+1, exactly once.
func (s *store) advance(ctx context.Context, tenantID, id string, cur int) (bool, error) {
	tag, err := s.db.Exec(ctx, `
		UPDATE approval_requests r SET current_step = current_step + 1, updated_at = now(), reminded_at = NULL, escalated_at = NULL,
		       due_at = (SELECT CASE WHEN d.sla_hours > 0 THEN now() + make_interval(hours => d.sla_hours) END FROM approval_definitions d WHERE d.id = r.definition_id)
		WHERE r.id = $1 AND r.tenant_id = $2 AND r.status = 'pending' AND r.current_step = $3`, id, tenantID, cur)
	return err == nil && tag.RowsAffected() == 1, err
}

// delegators returns whose approvals userID may decide today.
func (s *store) delegators(ctx context.Context, tenantID, userID string) ([]string, error) {
	rows, err := s.db.Query(ctx, `SELECT user_id FROM approval_delegations
		WHERE tenant_id = $1 AND delegate_id = $2 AND (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN from_date AND to_date`, tenantID, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func (s *store) delegations(ctx context.Context, tenantID, userID string) ([]Delegation, error) {
	rows, err := s.db.Query(ctx, `SELECT id, user_id, delegate_id, from_date::text, to_date::text FROM approval_delegations
		WHERE tenant_id = $1 AND (user_id = $2 OR delegate_id = $2) AND to_date >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date ORDER BY from_date`, tenantID, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Delegation])
}

func (s *store) insertDelegation(ctx context.Context, tenantID string, d Delegation) error {
	_, err := s.db.Exec(ctx, `INSERT INTO approval_delegations (id, tenant_id, user_id, delegate_id, from_date, to_date)
		VALUES ($1, $2, $3, $4, $5, $6)`, d.ID, tenantID, d.UserID, d.DelegateID, d.FromDate, d.ToDate)
	return err
}

func (s *store) deleteDelegation(ctx context.Context, tenantID, userID, id string) error {
	tag, err := s.db.Exec(ctx, `DELETE FROM approval_delegations WHERE id = $1 AND tenant_id = $2 AND user_id = $3`, id, tenantID, userID)
	if err == nil && tag.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return err
}

func modesJSON(v []string) []byte {
	if v == nil {
		v = []string{}
	}
	b, _ := json.Marshal(v)
	return b
}

// vote records that users agree at step of a request where every approver must agree. Once all of
// required have, it moves the request on (next step, or approved) in the same transaction, so two
// last voters at the same moment cannot both, or neither, finish it. Returns whether it moved on.
func (s *store) vote(ctx context.Context, tenantID, requestID string, step, total int, users, required []string) (bool, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var status string
	var cur int
	err = tx.QueryRow(ctx, `SELECT status, current_step FROM approval_requests WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
		requestID, tenantID).Scan(&status, &cur)
	if err != nil {
		return false, err
	}
	if status != "pending" || cur != step {
		return false, apperr.Conflict
	}
	for _, u := range users {
		if _, err := tx.Exec(ctx, `INSERT INTO approval_votes (request_id, tenant_id, step, user_id) VALUES ($1, $2, $3, $4)
			ON CONFLICT DO NOTHING`, requestID, tenantID, step, u); err != nil {
			return false, err
		}
	}
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM approval_votes WHERE request_id = $1 AND step = $2 AND user_id = ANY($3)`,
		requestID, step, required).Scan(&n); err != nil {
		return false, err
	}
	done := n >= len(required)
	if done {
		q := `UPDATE approval_requests r SET current_step = current_step + 1, updated_at = now(), reminded_at = NULL, escalated_at = NULL,
		       due_at = (SELECT CASE WHEN d.sla_hours > 0 THEN now() + make_interval(hours => d.sla_hours) END FROM approval_definitions d WHERE d.id = r.definition_id)
		      WHERE r.id = $1`
		if step >= total {
			q = `UPDATE approval_requests SET status = 'approved', updated_at = now(), decided_at = now(), due_at = NULL WHERE id = $1`
		}
		if _, err := tx.Exec(ctx, q, requestID); err != nil {
			return false, err
		}
	}
	return done, tx.Commit(ctx)
}

// votes lists who already agreed at a step.
func (s *store) votes(ctx context.Context, tenantID, requestID string, step int) ([]string, error) {
	rows, err := s.db.Query(ctx, `SELECT user_id FROM approval_votes WHERE request_id = $1 AND tenant_id = $2 AND step = $3`,
		requestID, tenantID, step)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func stepsJSON(v [][]string) []byte {
	if v == nil {
		v = [][]string{}
	}
	b, _ := json.Marshal(v)
	return b
}

func (s *store) transitionFromPending(ctx context.Context, tenantID, id, status string) (bool, error) {
	tag, err := s.db.Exec(ctx, `
		UPDATE approval_requests SET status = $3, updated_at = now(), decided_at = now(), due_at = NULL
		WHERE id = $1 AND tenant_id = $2 AND status = 'pending'
	`, id, tenantID, status)
	return err == nil && tag.RowsAffected() == 1, err
}

func (s *store) timelineForRequest(ctx context.Context, tenantID, requestID string) ([]TimelineItem, error) {
	rows, err := s.db.Query(ctx, `
		SELECT tl.id, tl.tenant_id, tl.request_id, tl.actor_id, COALESCE(u.display_name, tl.actor_id), tl.action, tl.comment, tl.created_at
		FROM approval_timeline tl
		JOIN users u ON u.id = tl.actor_id
		WHERE tl.tenant_id = $1 AND tl.request_id = $2
		ORDER BY tl.created_at ASC
	`, tenantID, requestID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]TimelineItem, 0)
	for rows.Next() {
		var item TimelineItem
		if err := rows.Scan(&item.ID, &item.TenantID, &item.RequestID, &item.ActorID, &item.ActorName, &item.Action, &item.Comment, &item.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// standIns are today's stand-ins for any of these people.
func (s *store) standIns(ctx context.Context, tenantID string, userIDs []string) ([]string, error) {
	rows, err := s.db.Query(ctx, `SELECT delegate_id FROM approval_delegations
		WHERE tenant_id = $1 AND user_id = ANY($2) AND (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN from_date AND to_date`, tenantID, userIDs)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func (s *store) activeMembers(ctx context.Context, tenantID string) ([]string, error) {
	rows, err := s.db.Query(ctx, `SELECT user_id FROM memberships WHERE tenant_id = $1 AND status = 'active'`, tenantID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}
