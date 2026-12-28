package minutes

import (
	"context"
	"encoding/json"
	"errors"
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

func (s *store) seedDefaultsIfEmpty(ctx context.Context, tenantID, creatorID string) error {
	return pglock.SeedOnce(ctx, s.db, "meeting_minutes", tenantID, func(tx pglock.DB) error {
		return (&store{db: tx}).seedDefaults(ctx, tenantID, creatorID)
	})
}

func (s *store) seedDefaults(ctx context.Context, tenantID, creatorID string) error {
	defaults := []Minute{
		{
			ID:              id.New(),
			TenantID:        tenantID,
			CreatorID:       creatorID,
			Title:           "Sprint Planning Quý 4 - Kế hoạch ra mắt LẠC 2.0",
			DurationSeconds: 2700,
			Status:          "ready",
			Summary:         "Cuộc họp thống nhất lộ trình hoàn thiện các phân hệ trọng điểm: Chấm công GPS, Quy trình phê duyệt, Biểu mẫu khảo sát và Biên bản AI. Đội ngũ kỹ thuật cam kết tối ưu hoá hiệu năng và hoàn tất kiểm thử trước ngày phát hành chính thức.",
			KeyPoints: []string{
				"Thống nhất phong cách thiết kế monochrome tối giản theo bản sắc LẠC cho toàn bộ ứng dụng web.",
				"Hoàn thành các phân hệ Chấm công nhân viên và Quy trình phê duyệt tự động.",
				"Đẩy mạnh tích hợp trợ lý AI thông minh vào tóm tắt biên bản họp và trích xuất danh sách công việc tự động.",
			},
			ActionItems: []ActionItem{
				{
					ID:        "act_1",
					Task:      "Hoàn thiện kiểm thử phân hệ Biểu mẫu và xuất báo cáo phản hồi",
					Assignee:  "Nguyễn Văn A",
					DueDate:   "2026-10-20",
					Completed: true,
				},
				{
					ID:        "act_2",
					Task:      "Kiểm tra tích hợp LiveKit video conference với chức năng ghi âm và phụ đề",
					Assignee:  "Trần Thị B",
					DueDate:   "2026-10-22",
					Completed: false,
				},
				{
					ID:        "act_3",
					Task:      "Chuẩn bị tài liệu hướng dẫn sử dụng và bàn giao cho người dùng cuối",
					Assignee:  "Lê Hoàng C",
					DueDate:   "2026-10-25",
					Completed: false,
				},
			},
			Transcript: []TranscriptSegment{
				{Speaker: "Nguyễn Văn A", Timestamp: "00:05", Text: "Chào mọi người, hôm nay chúng ta bắt đầu buổi Sprint Planning quý 4 với mục tiêu cốt lõi là hoàn thiện các phân hệ của LẠC."},
				{Speaker: "Trần Thị B", Timestamp: "02:15", Text: "Về hạ tầng LiveKit và Video Conference, hệ thống đang hoạt động rất mượt mà trên môi trường thử nghiệm."},
				{Speaker: "Lê Hoàng C", Timestamp: "05:40", Text: "Tôi đề xuất chúng ta tích hợp thẳng tính năng AI Meeting Notes vào để người dùng sau khi họp có thể nhận ngay tóm tắt và việc cần làm."},
				{Speaker: "Nguyễn Văn A", Timestamp: "08:10", Text: "Đồng ý, tôi sẽ phụ trách kiểm thử và hoàn thiện giao diện cho tính năng này."},
			},
			Notes:     "Tất cả các thành viên đã đồng thuận với kế hoạch triển khai. Buổi họp tiếp theo sẽ diễn ra vào thứ Hai tuần tới.",
			CreatedAt: time.Now().Add(-2 * time.Hour),
			UpdatedAt: time.Now().Add(-2 * time.Hour),
		},
		{
			ID:              id.New(),
			TenantID:        tenantID,
			CreatorID:       creatorID,
			Title:           "Họp giao ban toàn công ty & Đánh giá tiến độ tháng 10",
			DurationSeconds: 1800,
			Status:          "ready",
			Summary:         "Đánh giá tổng quan các chỉ số vận hành và tình hình sử dụng không gian làm việc số trong tháng 10. Tỷ lệ chấm công đúng giờ đạt 94.5%, các luồng duyệt đơn diễn ra nhanh hơn 35%.",
			KeyPoints: []string{
				"Hiệu suất xử lý yêu cầu phê duyệt nội bộ tăng đáng kể nhờ hệ thống thông báo tức thì.",
				"Khuyến khích các phòng ban số hóa 100% biểu mẫu khảo sát và đăng ký lên hệ thống.",
			},
			ActionItems: []ActionItem{
				{
					ID:        "act_4",
					Task:      "Tổ chức buổi đào tạo hướng dẫn sử dụng các công cụ mới cho toàn thể nhân viên",
					Assignee:  "Phòng Nhân sự",
					DueDate:   "2026-10-18",
					Completed: false,
				},
			},
			Transcript: []TranscriptSegment{
				{Speaker: "Ban Giám đốc", Timestamp: "00:10", Text: "Chào toàn thể anh chị em, tháng 10 này chúng ta ghi nhận nhiều bước tiến tích cực trong chuyển đổi số nội bộ."},
				{Speaker: "Phòng Vận hành", Timestamp: "04:30", Text: "Nhân viên phản hồi rất tích cực về giao diện mới của Workplace và tốc độ phê duyệt đơn từ."},
			},
			Notes:     "Tiếp tục duy trì nhịp độ làm việc và sẵn sàng cho các cột mốc tiếp theo.",
			CreatedAt: time.Now().Add(-24 * time.Hour),
			UpdatedAt: time.Now().Add(-24 * time.Hour),
		},
	}

	for _, m := range defaults {
		kpJSON, _ := json.Marshal(m.KeyPoints)
		actJSON, _ := json.Marshal(m.ActionItems)
		trJSON, _ := json.Marshal(m.Transcript)
		_, err := s.db.Exec(ctx, `
			INSERT INTO meeting_minutes (id, tenant_id, creator_id, meeting_id, title, recording_url, duration_seconds, status, summary, key_points, action_items, transcript, notes, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
		`, m.ID, m.TenantID, m.CreatorID, m.MeetingID, m.Title, m.RecordingURL, m.DurationSeconds, m.Status, m.Summary, kpJSON, actJSON, trJSON, m.Notes, m.CreatedAt, m.UpdatedAt)
		if err != nil {
			return err
		}
	}
	return nil
}

func (s *store) minutes(ctx context.Context, tenantID, meetingID, search string) ([]Minute, error) {
	q := `
		SELECT m.id, m.tenant_id, m.creator_id, coalesce(u.display_name, '') as creator_name,
		       m.meeting_id, coalesce(mt.title, '') as meeting_title,
		       m.title, m.recording_url, m.duration_seconds, m.status,
		       m.summary, m.key_points, m.action_items, m.transcript, m.notes,
		       m.created_at, m.updated_at
		FROM meeting_minutes m
		LEFT JOIN users u ON m.creator_id = u.id
		LEFT JOIN meetings mt ON m.meeting_id = mt.id
		WHERE m.tenant_id = $1
	`
	args := []any{tenantID}

	if meetingID != "" {
		args = append(args, meetingID)
		q += ` AND m.meeting_id = $` + itoa(len(args))
	}
	if search != "" {
		args = append(args, "%"+search+"%")
		q += ` AND (m.title ILIKE $` + itoa(len(args)) + ` OR m.summary ILIKE $` + itoa(len(args)) + `)`
	}

	q += ` ORDER BY m.created_at DESC`

	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Minute
	for rows.Next() {
		var m Minute
		var kpRaw, actRaw, trRaw []byte
		if err := rows.Scan(
			&m.ID, &m.TenantID, &m.CreatorID, &m.CreatorName,
			&m.MeetingID, &m.MeetingTitle,
			&m.Title, &m.RecordingURL, &m.DurationSeconds, &m.Status,
			&m.Summary, &kpRaw, &actRaw, &trRaw, &m.Notes,
			&m.CreatedAt, &m.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(kpRaw, &m.KeyPoints)
		_ = json.Unmarshal(actRaw, &m.ActionItems)
		_ = json.Unmarshal(trRaw, &m.Transcript)
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *store) minuteByID(ctx context.Context, tenantID, minuteID string) (Minute, error) {
	q := `
		SELECT m.id, m.tenant_id, m.creator_id, coalesce(u.display_name, '') as creator_name,
		       m.meeting_id, coalesce(mt.title, '') as meeting_title,
		       m.title, m.recording_url, m.duration_seconds, m.status,
		       m.summary, m.key_points, m.action_items, m.transcript, m.notes,
		       m.created_at, m.updated_at
		FROM meeting_minutes m
		LEFT JOIN users u ON m.creator_id = u.id
		LEFT JOIN meetings mt ON m.meeting_id = mt.id
		WHERE m.tenant_id = $1 AND m.id = $2
	`
	var m Minute
	var kpRaw, actRaw, trRaw []byte
	err := s.db.QueryRow(ctx, q, tenantID, minuteID).Scan(
		&m.ID, &m.TenantID, &m.CreatorID, &m.CreatorName,
		&m.MeetingID, &m.MeetingTitle,
		&m.Title, &m.RecordingURL, &m.DurationSeconds, &m.Status,
		&m.Summary, &kpRaw, &actRaw, &trRaw, &m.Notes,
		&m.CreatedAt, &m.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Minute{}, apperr.NotFound
		}
		return Minute{}, err
	}
	_ = json.Unmarshal(kpRaw, &m.KeyPoints)
	_ = json.Unmarshal(actRaw, &m.ActionItems)
	_ = json.Unmarshal(trRaw, &m.Transcript)
	return m, nil
}

func (s *store) insertMinute(ctx context.Context, m Minute) error {
	kpJSON, _ := json.Marshal(m.KeyPoints)
	actJSON, _ := json.Marshal(m.ActionItems)
	trJSON, _ := json.Marshal(m.Transcript)
	_, err := s.db.Exec(ctx, `
		INSERT INTO meeting_minutes (id, tenant_id, creator_id, meeting_id, title, recording_url, duration_seconds, status, summary, key_points, action_items, transcript, notes, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
	`, m.ID, m.TenantID, m.CreatorID, m.MeetingID, m.Title, m.RecordingURL, m.DurationSeconds, m.Status, m.Summary, kpJSON, actJSON, trJSON, m.Notes, m.CreatedAt, m.UpdatedAt)
	return err
}

func (s *store) updateMinute(ctx context.Context, m Minute) error {
	kpJSON, _ := json.Marshal(m.KeyPoints)
	actJSON, _ := json.Marshal(m.ActionItems)
	trJSON, _ := json.Marshal(m.Transcript)
	res, err := s.db.Exec(ctx, `
		UPDATE meeting_minutes
		SET title = $1, recording_url = $2, duration_seconds = $3, status = $4,
		    summary = $5, key_points = $6, action_items = $7, transcript = $8, notes = $9, updated_at = $10
		WHERE tenant_id = $11 AND id = $12
	`, m.Title, m.RecordingURL, m.DurationSeconds, m.Status, m.Summary, kpJSON, actJSON, trJSON, m.Notes, time.Now(), m.TenantID, m.ID)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) deleteMinute(ctx context.Context, tenantID, minuteID string) error {
	res, err := s.db.Exec(ctx, `DELETE FROM meeting_minutes WHERE tenant_id = $1 AND id = $2`, tenantID, minuteID)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func itoa(i int) string {
	var b [20]byte
	bp := len(b)
	for i >= 10 {
		q := i / 10
		bp--
		b[bp] = byte('0' + i - q*10)
		i = q
	}
	bp--
	b[bp] = byte('0' + i)
	return string(b[bp:])
}
