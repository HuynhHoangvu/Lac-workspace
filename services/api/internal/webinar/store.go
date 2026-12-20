package webinar

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	db *pgxpool.Pool
}

func NewStore(db *pgxpool.Pool) *Store {
	return &Store{db: db}
}

// ── Webinars ────────────────────────────────────────────────────────────────

func (s *Store) ListWebinars(ctx context.Context, tenantID string, status string, search string) ([]Webinar, error) {
	query := `
		SELECT w.id, w.tenant_id, w.title, w.description, w.cover_url,
		       w.speaker_name, w.speaker_title, w.speaker_avatar,
		       w.status, w.scheduled_start, w.scheduled_end, w.stream_url,
		       w.is_public, w.max_attendees, w.recording_file_id, w.created_by,
		       COALESCE(COUNT(r.id), 0) AS attendee_count,
		       w.created_at, w.updated_at
		FROM webinars w
		LEFT JOIN webinar_registrations r ON r.tenant_id = w.tenant_id AND r.webinar_id = w.id
		WHERE w.tenant_id = $1
	`
	args := []any{tenantID}
	idx := 2

	if status != "" {
		query += fmt.Sprintf(" AND w.status = $%d", idx)
		args = append(args, status)
		idx++
	}

	if search != "" {
		query += fmt.Sprintf(" AND (w.title ILIKE $%d OR w.speaker_name ILIKE $%d)", idx, idx)
		args = append(args, "%"+search+"%")
	}

	query += " GROUP BY w.id ORDER BY w.scheduled_start ASC"

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list webinars: %w", err)
	}
	defer rows.Close()

	var list []Webinar
	for rows.Next() {
		var w Webinar
		if err := rows.Scan(
			&w.ID, &w.TenantID, &w.Title, &w.Description, &w.CoverURL,
			&w.SpeakerName, &w.SpeakerTitle, &w.SpeakerAvatar,
			&w.Status, &w.ScheduledStart, &w.ScheduledEnd, &w.StreamURL,
			&w.IsPublic, &w.MaxAttendees, &w.RecordingFileID, &w.CreatedBy,
			&w.AttendeeCount, &w.CreatedAt, &w.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan webinar: %w", err)
		}
		list = append(list, w)
	}
	if list == nil {
		list = []Webinar{}
	}
	return list, nil
}

func (s *Store) GetWebinar(ctx context.Context, tenantID, webinarID string) (*Webinar, error) {
	query := `
		SELECT w.id, w.tenant_id, w.title, w.description, w.cover_url,
		       w.speaker_name, w.speaker_title, w.speaker_avatar,
		       w.status, w.scheduled_start, w.scheduled_end, w.stream_url,
		       w.is_public, w.max_attendees, w.recording_file_id, w.created_by,
		       COALESCE(COUNT(r.id), 0) AS attendee_count,
		       w.created_at, w.updated_at
		FROM webinars w
		LEFT JOIN webinar_registrations r ON r.tenant_id = w.tenant_id AND r.webinar_id = w.id
		WHERE w.tenant_id = $1 AND w.id = $2
		GROUP BY w.id
	`
	var w Webinar
	err := s.db.QueryRow(ctx, query, tenantID, webinarID).Scan(
		&w.ID, &w.TenantID, &w.Title, &w.Description, &w.CoverURL,
		&w.SpeakerName, &w.SpeakerTitle, &w.SpeakerAvatar,
		&w.Status, &w.ScheduledStart, &w.ScheduledEnd, &w.StreamURL,
		&w.IsPublic, &w.MaxAttendees, &w.RecordingFileID, &w.CreatedBy,
		&w.AttendeeCount, &w.CreatedAt, &w.UpdatedAt,
	)
	if err == pgx.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get webinar: %w", err)
	}
	return &w, nil
}

func (s *Store) CreateWebinar(ctx context.Context, tenantID, userID string, in CreateWebinarInput) (*Webinar, error) {
	query := `
		INSERT INTO webinars (
			tenant_id, title, description, cover_url,
			speaker_name, speaker_title, speaker_avatar,
			status, scheduled_start, scheduled_end, stream_url,
			is_public, max_attendees, created_by
		) VALUES (
			$1, $2, $3, $4,
			$5, $6, $7,
			'scheduled', $8, $9, $10,
			$11, $12, NULLIF($13, '')
		)
		RETURNING id, tenant_id, title, description, cover_url,
		          speaker_name, speaker_title, speaker_avatar,
		          status, scheduled_start, scheduled_end, stream_url,
		          is_public, max_attendees, recording_file_id, created_by,
		          0, created_at, updated_at
	`
	var w Webinar
	err := s.db.QueryRow(ctx, query,
		tenantID, in.Title, in.Description, in.CoverURL,
		in.SpeakerName, in.SpeakerTitle, in.SpeakerAvatar,
		in.ScheduledStart, in.ScheduledEnd, in.StreamURL,
		in.IsPublic, in.MaxAttendees, userID,
	).Scan(
		&w.ID, &w.TenantID, &w.Title, &w.Description, &w.CoverURL,
		&w.SpeakerName, &w.SpeakerTitle, &w.SpeakerAvatar,
		&w.Status, &w.ScheduledStart, &w.ScheduledEnd, &w.StreamURL,
		&w.IsPublic, &w.MaxAttendees, &w.RecordingFileID, &w.CreatedBy,
		&w.AttendeeCount, &w.CreatedAt, &w.UpdatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("create webinar: %w", err)
	}
	return &w, nil
}

func (s *Store) UpdateWebinar(ctx context.Context, tenantID, webinarID string, in UpdateWebinarInput) (*Webinar, error) {
	query := `
		UPDATE webinars
		SET title = COALESCE($3, title),
		    description = COALESCE($4, description),
		    cover_url = COALESCE($5, cover_url),
		    speaker_name = COALESCE($6, speaker_name),
		    speaker_title = COALESCE($7, speaker_title),
		    speaker_avatar = COALESCE($8, speaker_avatar),
		    status = COALESCE($9, status),
		    scheduled_start = COALESCE($10, scheduled_start),
		    scheduled_end = COALESCE($11, scheduled_end),
		    stream_url = COALESCE($12, stream_url),
		    is_public = COALESCE($13, is_public),
		    max_attendees = COALESCE($14, max_attendees),
		    updated_at = NOW()
		WHERE tenant_id = $1 AND id = $2
		RETURNING id, tenant_id, title, description, cover_url,
		          speaker_name, speaker_title, speaker_avatar,
		          status, scheduled_start, scheduled_end, stream_url,
		          is_public, max_attendees, recording_file_id, created_by,
		          created_at, updated_at
	`
	var w Webinar
	err := s.db.QueryRow(ctx, query,
		tenantID, webinarID,
		in.Title, in.Description, in.CoverURL,
		in.SpeakerName, in.SpeakerTitle, in.SpeakerAvatar,
		in.Status, in.ScheduledStart, in.ScheduledEnd,
		in.StreamURL, in.IsPublic, in.MaxAttendees,
	).Scan(
		&w.ID, &w.TenantID, &w.Title, &w.Description, &w.CoverURL,
		&w.SpeakerName, &w.SpeakerTitle, &w.SpeakerAvatar,
		&w.Status, &w.ScheduledStart, &w.ScheduledEnd, &w.StreamURL,
		&w.IsPublic, &w.MaxAttendees, &w.RecordingFileID, &w.CreatedBy,
		&w.CreatedAt, &w.UpdatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("update webinar: %w", err)
	}
	return &w, nil
}

func (s *Store) DeleteWebinar(ctx context.Context, tenantID, webinarID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM webinars WHERE tenant_id = $1 AND id = $2`, tenantID, webinarID)
	return err
}

func (s *Store) UpdateWebinarStatus(ctx context.Context, tenantID, webinarID, status string) error {
	_, err := s.db.Exec(ctx, `UPDATE webinars SET status = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, webinarID, status)
	return err
}

// ── Registrations ───────────────────────────────────────────────────────────

func (s *Store) ListRegistrations(ctx context.Context, tenantID, webinarID string) ([]Registration, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, webinar_id, user_id, name, email, company, registered_at, attended
		FROM webinar_registrations
		WHERE tenant_id = $1 AND webinar_id = $2
		ORDER BY registered_at DESC
	`, tenantID, webinarID)
	if err != nil {
		return nil, fmt.Errorf("list registrations: %w", err)
	}
	defer rows.Close()

	var list []Registration
	for rows.Next() {
		var r Registration
		if err := rows.Scan(&r.ID, &r.TenantID, &r.WebinarID, &r.UserID, &r.Name, &r.Email, &r.Company, &r.RegisteredAt, &r.Attended); err != nil {
			return nil, fmt.Errorf("scan registration: %w", err)
		}
		list = append(list, r)
	}
	if list == nil {
		list = []Registration{}
	}
	return list, nil
}

func (s *Store) Register(ctx context.Context, tenantID, webinarID, userID string, in RegisterInput) (*Registration, error) {
	query := `
		INSERT INTO webinar_registrations (tenant_id, webinar_id, user_id, name, email, company)
		VALUES ($1, $2, NULLIF($3, ''), $4, $5, $6)
		ON CONFLICT (tenant_id, webinar_id, email) DO UPDATE
		SET name = EXCLUDED.name, company = EXCLUDED.company
		RETURNING id, tenant_id, webinar_id, user_id, name, email, company, registered_at, attended
	`
	var r Registration
	err := s.db.QueryRow(ctx, query, tenantID, webinarID, userID, in.Name, in.Email, in.Company).Scan(
		&r.ID, &r.TenantID, &r.WebinarID, &r.UserID, &r.Name, &r.Email, &r.Company, &r.RegisteredAt, &r.Attended,
	)
	if err != nil {
		return nil, fmt.Errorf("register webinar: %w", err)
	}
	return &r, nil
}

// ── QA ──────────────────────────────────────────────────────────────────────

func (s *Store) ListQA(ctx context.Context, tenantID, webinarID string) ([]QAItem, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, webinar_id, user_id, user_name, question, upvotes, is_answered, answer, created_at
		FROM webinar_qa
		WHERE tenant_id = $1 AND webinar_id = $2
		ORDER BY upvotes DESC, created_at ASC
	`, tenantID, webinarID)
	if err != nil {
		return nil, fmt.Errorf("list qa: %w", err)
	}
	defer rows.Close()

	var list []QAItem
	for rows.Next() {
		var q QAItem
		if err := rows.Scan(&q.ID, &q.TenantID, &q.WebinarID, &q.UserID, &q.UserName, &q.Question, &q.Upvotes, &q.IsAnswered, &q.Answer, &q.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan qa: %w", err)
		}
		list = append(list, q)
	}
	if list == nil {
		list = []QAItem{}
	}
	return list, nil
}

func (s *Store) AskQA(ctx context.Context, tenantID, webinarID, userID string, in AskQAInput) (*QAItem, error) {
	query := `
		INSERT INTO webinar_qa (tenant_id, webinar_id, user_id, user_name, question)
		VALUES ($1, $2, NULLIF($3, ''), $4, $5)
		RETURNING id, tenant_id, webinar_id, user_id, user_name, question, upvotes, is_answered, answer, created_at
	`
	var q QAItem
	err := s.db.QueryRow(ctx, query, tenantID, webinarID, userID, in.UserName, in.Question).Scan(
		&q.ID, &q.TenantID, &q.WebinarID, &q.UserID, &q.UserName, &q.Question, &q.Upvotes, &q.IsAnswered, &q.Answer, &q.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("ask qa: %w", err)
	}
	return &q, nil
}

func (s *Store) UpvoteQA(ctx context.Context, tenantID, qaID string) error {
	_, err := s.db.Exec(ctx, `
		UPDATE webinar_qa SET upvotes = upvotes + 1 WHERE tenant_id = $1 AND id = $2
	`, tenantID, qaID)
	return err
}

func (s *Store) AnswerQA(ctx context.Context, tenantID, qaID, answer string) error {
	_, err := s.db.Exec(ctx, `
		UPDATE webinar_qa SET is_answered = TRUE, answer = $3 WHERE tenant_id = $1 AND id = $2
	`, tenantID, qaID, answer)
	return err
}

// ── Polls ───────────────────────────────────────────────────────────────────

func (s *Store) ListPolls(ctx context.Context, tenantID, webinarID string) ([]Poll, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, webinar_id, question, options, status, created_at
		FROM webinar_polls
		WHERE tenant_id = $1 AND webinar_id = $2
		ORDER BY created_at DESC
	`, tenantID, webinarID)
	if err != nil {
		return nil, fmt.Errorf("list polls: %w", err)
	}
	defer rows.Close()

	var list []Poll
	for rows.Next() {
		var p Poll
		var rawOptions []byte
		if err := rows.Scan(&p.ID, &p.TenantID, &p.WebinarID, &p.Question, &rawOptions, &p.Status, &p.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan poll: %w", err)
		}
		if len(rawOptions) > 0 {
			_ = json.Unmarshal(rawOptions, &p.Options)
		}
		list = append(list, p)
	}
	if list == nil {
		list = []Poll{}
	}
	return list, nil
}

func (s *Store) CreatePoll(ctx context.Context, tenantID, webinarID string, in CreatePollInput) (*Poll, error) {
	opts := make([]PollOption, 0, len(in.Options))
	for i, opt := range in.Options {
		opts = append(opts, PollOption{
			ID:    fmt.Sprintf("opt_%d", i+1),
			Text:  opt,
			Votes: 0,
		})
	}
	raw, _ := json.Marshal(opts)

	query := `
		INSERT INTO webinar_polls (tenant_id, webinar_id, question, options)
		VALUES ($1, $2, $3, $4)
		RETURNING id, tenant_id, webinar_id, question, options, status, created_at
	`
	var p Poll
	var rawOut []byte
	err := s.db.QueryRow(ctx, query, tenantID, webinarID, in.Question, raw).Scan(
		&p.ID, &p.TenantID, &p.WebinarID, &p.Question, &rawOut, &p.Status, &p.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("create poll: %w", err)
	}
	if len(rawOut) > 0 {
		_ = json.Unmarshal(rawOut, &p.Options)
	}
	return &p, nil
}

func (s *Store) VotePoll(ctx context.Context, tenantID, pollID, optionID string) error {
	query := `
		UPDATE webinar_polls
		SET options = (
			SELECT jsonb_agg(
				CASE
					WHEN item->>'id' = $3 THEN jsonb_set(item, '{votes}', to_jsonb((item->>'votes')::int + 1))
					ELSE item
				END
			)
			FROM jsonb_array_elements(options) AS item
		)
		WHERE tenant_id = $1 AND id = $2
	`
	_, err := s.db.Exec(ctx, query, tenantID, pollID, optionID)
	return err
}
