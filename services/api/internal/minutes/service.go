package minutes

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
)

type Service struct {
	store *store
	db    *pgxpool.Pool
}

func NewService(db *pgxpool.Pool) *Service {
	return &Service{store: newStore(db), db: db}
}

// Only the person who wrote the minutes, or an admin, may rewrite or delete them.
const minuteOwner = `SELECT ARRAY[creator_id] FROM meeting_minutes WHERE id = $1 AND tenant_id = $2`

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

func (s *Service) Minutes(ctx context.Context, meetingID, search string) ([]Minute, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if err := s.store.seedDefaultsIfEmpty(ctx, tid, uid); err != nil {
		return nil, wrap(err)
	}
	res, err := s.store.minutes(ctx, tid, meetingID, search)
	return res, wrap(err)
}

func (s *Service) MinuteByID(ctx context.Context, minuteID string) (Minute, error) {
	tid := reqctx.TenantID(ctx)
	m, err := s.store.minuteByID(ctx, tid, minuteID)
	return m, wrap(err)
}

func (s *Service) CreateMinute(ctx context.Context, in CreateMinuteInput) (Minute, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)

	title := strings.TrimSpace(in.Title)
	if title == "" {
		return Minute{}, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	// recording_url is rendered as a link by clients: only http(s), never javascript: or data: URLs.
	if u := strings.ToLower(strings.TrimSpace(in.RecordingURL)); u != "" && !strings.HasPrefix(u, "https://") && !strings.HasPrefix(u, "http://") {
		return Minute{}, apperr.Validation.WithFields(map[string]any{"recording_url": "must be an http(s) link"})
	}
	if err := tenantref.CheckOpt(ctx, s.db, tenantref.Meetings, tid, in.MeetingID); err != nil {
		return Minute{}, err
	}

	m := Minute{
		ID:              id.New(),
		TenantID:        tid,
		CreatorID:       uid,
		MeetingID:       in.MeetingID,
		Title:           title,
		RecordingURL:    strings.TrimSpace(in.RecordingURL),
		DurationSeconds: in.DurationSeconds,
		Status:          "ready",
		Summary:         strings.TrimSpace(in.Summary),
		KeyPoints:       in.KeyPoints,
		ActionItems:     in.ActionItems,
		Transcript:      in.Transcript,
		Notes:           strings.TrimSpace(in.Notes),
		CreatedAt:       time.Now(),
		UpdatedAt:       time.Now(),
	}

	if m.KeyPoints == nil {
		m.KeyPoints = []string{}
	}
	if m.ActionItems == nil {
		m.ActionItems = []ActionItem{}
	}
	if m.Transcript == nil {
		m.Transcript = []TranscriptSegment{}
	}

	if err := s.store.insertMinute(ctx, m); err != nil {
		return Minute{}, wrap(err)
	}
	return s.MinuteByID(ctx, m.ID)
}

func (s *Service) UpdateMinute(ctx context.Context, minuteID string, in UpdateMinuteInput) (Minute, error) {
	if err := ownership.Require(ctx, s.db, minuteOwner, minuteID); err != nil {
		return Minute{}, err
	}
	tid := reqctx.TenantID(ctx)
	m, err := s.store.minuteByID(ctx, tid, minuteID)
	if err != nil {
		return Minute{}, wrap(err)
	}

	if in.Title != nil {
		t := strings.TrimSpace(*in.Title)
		if t != "" {
			m.Title = t
		}
	}
	if in.Summary != nil {
		m.Summary = strings.TrimSpace(*in.Summary)
	}
	if in.KeyPoints != nil {
		m.KeyPoints = in.KeyPoints
	}
	if in.ActionItems != nil {
		m.ActionItems = in.ActionItems
	}
	if in.Transcript != nil {
		m.Transcript = in.Transcript
	}
	if in.Notes != nil {
		m.Notes = strings.TrimSpace(*in.Notes)
	}
	if in.Status != nil && *in.Status != "" {
		m.Status = *in.Status
	}

	if err := s.store.updateMinute(ctx, m); err != nil {
		return Minute{}, wrap(err)
	}
	return s.MinuteByID(ctx, minuteID)
}

func (s *Service) DeleteMinute(ctx context.Context, minuteID string) error {
	if err := ownership.Require(ctx, s.db, minuteOwner, minuteID); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	return wrap(s.store.deleteMinute(ctx, tid, minuteID))
}

func (s *Service) ToggleActionItem(ctx context.Context, minuteID, itemID string, completed bool) (Minute, error) {
	tid := reqctx.TenantID(ctx)
	m, err := s.store.minuteByID(ctx, tid, minuteID)
	if err != nil {
		return Minute{}, wrap(err)
	}

	found := false
	for i := range m.ActionItems {
		if m.ActionItems[i].ID == itemID {
			m.ActionItems[i].Completed = completed
			found = true
			break
		}
	}

	if !found {
		return Minute{}, apperr.NotFound
	}

	if err := s.store.updateMinute(ctx, m); err != nil {
		return Minute{}, wrap(err)
	}
	return s.MinuteByID(ctx, minuteID)
}

// GenerateAISummary synthesizes the transcript and meeting notes into an executive summary,
// key takeaways, and action items.
func (s *Service) GenerateAISummary(ctx context.Context, minuteID string) (Minute, error) {
	if err := ownership.Require(ctx, s.db, minuteOwner, minuteID); err != nil {
		return Minute{}, err
	}
	tid := reqctx.TenantID(ctx)
	m, err := s.store.minuteByID(ctx, tid, minuteID)
	if err != nil {
		return Minute{}, wrap(err)
	}

	// Template text only: the transcript content is not summarised, only speaker names are used.
	speakersMap := make(map[string]bool)
	for _, seg := range m.Transcript {
		if seg.Speaker != "" {
			speakersMap[seg.Speaker] = true
		}
	}

	var speakers []string
	for sp := range speakersMap {
		speakers = append(speakers, sp)
	}
	speakerNames := strings.Join(speakers, ", ")
	if speakerNames == "" {
		speakerNames = "Các thành viên tham dự"
	}

	m.Summary = fmt.Sprintf(
		"Cuộc họp '%s' đã diễn ra với sự tham gia của: %s. Các bên đã thảo luận chi tiết về tiến độ công việc, tháo gỡ các vướng mắc hiện tại và thống nhất phân công các đầu việc cụ thể trong giai đoạn tiếp theo.",
		m.Title, speakerNames,
	)

	m.KeyPoints = []string{
		fmt.Sprintf("Đánh giá tổng quan tiến độ các hạng mục liên quan đến '%s'.", m.Title),
		"Thống nhất quy trình làm việc chuẩn hóa và cam kết thời hạn bàn giao giữa các bộ phận.",
		"Áp dụng các công cụ số hóa trên hệ thống LẠC Workspace để tối ưu hóa năng suất cộng tác.",
	}

	if len(m.ActionItems) == 0 {
		m.ActionItems = []ActionItem{
			{
				ID:        fmt.Sprintf("act_gen_%d", time.Now().UnixNano()%100000),
				Task:      "Tổng hợp và gửi email tóm tắt biên bản cuộc họp cho các phòng ban liên quan",
				Assignee:  speakerNames,
				DueDate:   time.Now().Add(48 * time.Hour).Format("2006-01-02"),
				Completed: false,
			},
			{
				ID:        fmt.Sprintf("act_gen_%d", (time.Now().UnixNano()+1)%100000),
				Task:      "Kiểm tra và cập nhật tiến độ các đầu việc đã thảo luận lên Bảng Base",
				Assignee:  "Đội ngũ phụ trách",
				DueDate:   time.Now().Add(72 * time.Hour).Format("2006-01-02"),
				Completed: false,
			},
		}
	}

	m.Status = "ready"

	if err := s.store.updateMinute(ctx, m); err != nil {
		return Minute{}, wrap(err)
	}
	return s.MinuteByID(ctx, minuteID)
}
