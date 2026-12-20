package forms

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

type store struct {
	db dbtx
}

// dbtx is satisfied by both *pgxpool.Pool and pgx.Tx, so the same queries run in or out of a transaction.
type dbtx interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func (s *store) with(tx pgx.Tx) *store { return &store{db: tx} }

func newStore(db dbtx) *store {
	return &store{db: db}
}

func (s *store) seedDefaultsIfEmpty(ctx context.Context, tenantID, creatorID string) error {
	var count int
	err := s.db.QueryRow(ctx, `SELECT count(*) FROM forms WHERE tenant_id = $1`, tenantID).Scan(&count)
	if err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	defaults := []Form{
		{
			ID:          id.New(),
			TenantID:    tenantID,
			CreatorID:   creatorID,
			Title:       "Khảo sát mức độ hài lòng của nhân viên (eNPS)",
			Description: "Khảo sát định kỳ nhằm lắng nghe trải nghiệm làm việc, môi trường và các đề xuất cải tiến nội bộ.",
			Status:      "published",
			Settings: FormSettings{
				IsPublic:       false,
				AllowMultiple:  false,
				RequireLogin:   true,
				NotifyOnSubmit: true,
				SubmitButton:   "Gửi phản hồi",
			},
			Schema: []FormField{
				{
					ID:       "department",
					Label:    "Bộ phận / Phòng ban của bạn",
					Type:     "single_choice",
					Required: true,
					Options:  []string{"Kỹ thuật & Công nghệ", "Sản phẩm & Thiết kế", "Kinh doanh & Marketing", "Vận hành & Nhân sự", "Tài chính & Kế toán"},
				},
				{
					ID:       "satisfaction_score",
					Label:    "Mức độ hài lòng chung đối với môi trường làm việc tại LẠC (1 đến 5)",
					Type:     "rating",
					Required: true,
				},
				{
					ID:       "recommend",
					Label:    "Bạn có sẵn lòng giới thiệu công ty cho bạn bè hoặc người quen gia nhập không?",
					Type:     "single_choice",
					Required: true,
					Options:  []string{"Rất sẵn lòng (9-10 điểm)", "Có thể (7-8 điểm)", "Phân vân (5-6 điểm)", "Chưa sẵn lòng (dưới 5 điểm)"},
				},
				{
					ID:          "feedback",
					Label:       "Những điều công ty nên cải thiện để hỗ trợ bạn phát triển tốt hơn?",
					Type:        "textarea",
					Required:    false,
					Placeholder: "Chia sẻ thoải mái suy nghĩ của bạn...",
				},
			},
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
		},
		{
			ID:          id.New(),
			TenantID:    tenantID,
			CreatorID:   creatorID,
			Title:       "Đăng ký tham gia hoạt động & Sự kiện nội bộ",
			Description: "Đăng ký tham dự chương trình Teambuilding & Workshop quý sắp tới cùng toàn thể đội ngũ.",
			Status:      "published",
			Settings: FormSettings{
				IsPublic:       true,
				AllowMultiple:  false,
				RequireLogin:   false,
				NotifyOnSubmit: false,
				SubmitButton:   "Xác nhận tham gia",
			},
			Schema: []FormField{
				{
					ID:          "full_name",
					Label:       "Họ và tên thành viên",
					Type:        "text",
					Required:    true,
					Placeholder: "Nguyễn Văn A",
				},
				{
					ID:       "session",
					Label:    "Ca tham dự phù hợp với bạn",
					Type:     "single_choice",
					Required: true,
					Options:  []string{"Buổi sáng (08:30 - 12:00)", "Buổi chiều (13:30 - 17:00)", "Cả ngày"},
				},
				{
					ID:       "transport",
					Label:    "Hình thức di chuyển",
					Type:     "single_choice",
					Required: true,
					Options:  []string{"Xe buýt chung của công ty", "Tự túc phương tiện cá nhân"},
				},
				{
					ID:          "diet_notes",
					Label:       "Lưu ý đặc biệt về đồ ăn uống (Ăn chay, dị ứng...)",
					Type:        "textarea",
					Required:    false,
					Placeholder: "Ghi rõ nếu bạn có yêu cầu dinh dưỡng riêng...",
				},
			},
			CreatedAt: time.Now(),
			UpdatedAt: time.Now(),
		},
	}

	for _, form := range defaults {
		schemaJSON, _ := json.Marshal(form.Schema)
		settingsJSON, _ := json.Marshal(form.Settings)
		_, err = s.db.Exec(ctx, `
			INSERT INTO forms (id, tenant_id, creator_id, title, description, schema, settings, status, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		`, form.ID, form.TenantID, form.CreatorID, form.Title, form.Description, schemaJSON, settingsJSON, form.Status, form.CreatedAt, form.UpdatedAt)
		if err != nil {
			return err
		}
	}
	return nil
}

func (s *store) forms(ctx context.Context, tenantID, status string) ([]Form, error) {
	q := `
		SELECT f.id, f.tenant_id, f.creator_id, coalesce(u.display_name, '') as creator_name,
		       f.title, f.description, f.schema, f.settings, f.status,
		       coalesce(r.cnt, 0) as response_count,
		       f.created_at, f.updated_at
		FROM forms f
		LEFT JOIN users u ON f.creator_id = u.id
		LEFT JOIN (
			SELECT form_id, count(*) as cnt
			FROM form_responses
			WHERE tenant_id = $1
			GROUP BY form_id
		) r ON f.id = r.form_id
		WHERE f.tenant_id = $1
	`
	args := []any{tenantID}
	if status != "" {
		args = append(args, status)
		q += ` AND f.status = $2`
	}
	q += ` ORDER BY f.created_at DESC`

	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Form
	for rows.Next() {
		var f Form
		var schemaRaw, settingsRaw []byte
		if err := rows.Scan(
			&f.ID, &f.TenantID, &f.CreatorID, &f.CreatorName,
			&f.Title, &f.Description, &schemaRaw, &settingsRaw, &f.Status,
			&f.ResponseCount, &f.CreatedAt, &f.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(schemaRaw, &f.Schema)
		_ = json.Unmarshal(settingsRaw, &f.Settings)
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *store) formByID(ctx context.Context, tenantID, formID string) (Form, error) {
	q := `
		SELECT f.id, f.tenant_id, f.creator_id, coalesce(u.display_name, '') as creator_name,
		       f.title, f.description, f.schema, f.settings, f.status,
		       coalesce(r.cnt, 0) as response_count,
		       f.created_at, f.updated_at
		FROM forms f
		LEFT JOIN users u ON f.creator_id = u.id
		LEFT JOIN (
			SELECT form_id, count(*) as cnt
			FROM form_responses
			WHERE tenant_id = $1 AND form_id = $2
			GROUP BY form_id
		) r ON f.id = r.form_id
		WHERE f.tenant_id = $1 AND f.id = $2
	`
	var f Form
	var schemaRaw, settingsRaw []byte
	err := s.db.QueryRow(ctx, q, tenantID, formID).Scan(
		&f.ID, &f.TenantID, &f.CreatorID, &f.CreatorName,
		&f.Title, &f.Description, &schemaRaw, &settingsRaw, &f.Status,
		&f.ResponseCount, &f.CreatedAt, &f.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Form{}, apperr.NotFound
		}
		return Form{}, err
	}
	_ = json.Unmarshal(schemaRaw, &f.Schema)
	_ = json.Unmarshal(settingsRaw, &f.Settings)
	return f, nil
}

func (s *store) insertForm(ctx context.Context, f Form) error {
	schemaJSON, _ := json.Marshal(f.Schema)
	settingsJSON, _ := json.Marshal(f.Settings)
	_, err := s.db.Exec(ctx, `
		INSERT INTO forms (id, tenant_id, creator_id, title, description, schema, settings, status, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
	`, f.ID, f.TenantID, f.CreatorID, f.Title, f.Description, schemaJSON, settingsJSON, f.Status, f.CreatedAt, f.UpdatedAt)
	return err
}

func (s *store) updateForm(ctx context.Context, f Form) error {
	schemaJSON, _ := json.Marshal(f.Schema)
	settingsJSON, _ := json.Marshal(f.Settings)
	res, err := s.db.Exec(ctx, `
		UPDATE forms
		SET title = $1, description = $2, schema = $3, settings = $4, status = $5, updated_at = $6
		WHERE tenant_id = $7 AND id = $8
	`, f.Title, f.Description, schemaJSON, settingsJSON, f.Status, time.Now(), f.TenantID, f.ID)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) deleteForm(ctx context.Context, tenantID, formID string) error {
	res, err := s.db.Exec(ctx, `DELETE FROM forms WHERE tenant_id = $1 AND id = $2`, tenantID, formID)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) insertResponse(ctx context.Context, r FormResponse) error {
	answersJSON, _ := json.Marshal(r.Answers)
	_, err := s.db.Exec(ctx, `
		INSERT INTO form_responses (id, tenant_id, form_id, respondent_id, respondent_name, respondent_email, answers, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`, r.ID, r.TenantID, r.FormID, r.RespondentID, r.RespondentName, r.RespondentEmail, answersJSON, r.CreatedAt)
	return err
}

func (s *store) responses(ctx context.Context, tenantID, formID string) ([]FormResponse, error) {
	rows, err := s.db.Query(ctx, `
		SELECT r.id, r.tenant_id, r.form_id, r.respondent_id,
		       coalesce(r.respondent_name, coalesce(u.display_name, 'Ẩn danh')) as respondent_name,
		       coalesce(r.respondent_email, coalesce(u.email, '')) as respondent_email,
		       r.answers, r.created_at
		FROM form_responses r
		LEFT JOIN users u ON r.respondent_id = u.id
		WHERE r.tenant_id = $1 AND r.form_id = $2
		ORDER BY r.created_at DESC
	`, tenantID, formID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []FormResponse
	for rows.Next() {
		var r FormResponse
		var answersRaw []byte
		if err := rows.Scan(
			&r.ID, &r.TenantID, &r.FormID, &r.RespondentID,
			&r.RespondentName, &r.RespondentEmail, &answersRaw, &r.CreatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(answersRaw, &r.Answers)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *store) userResponseCount(ctx context.Context, tenantID, formID, userID string) (int, error) {
	var count int
	err := s.db.QueryRow(ctx, `
		SELECT count(*) FROM form_responses
		WHERE tenant_id = $1 AND form_id = $2 AND respondent_id = $3
	`, tenantID, formID, userID).Scan(&count)
	return count, err
}
