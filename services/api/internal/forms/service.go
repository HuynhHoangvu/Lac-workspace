package forms

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/pglock"
	"github.com/lark-platform/api/shared/reqctx"
)

type Notifier interface {
	Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error
}

type Service struct {
	pool   *pgxpool.Pool
	store  *store
	notify Notifier
	tables Tables
	bus    *events.Bus
}

func NewService(db *pgxpool.Pool, notify Notifier) *Service {
	return &Service{pool: db, store: newStore(db), notify: notify}
}

func (s *Service) isAdminOrCreator(ctx context.Context, creatorID string) bool {
	uid := reqctx.UserID(ctx)
	if uid != "" && uid == creatorID {
		return true
	}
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

func (s *Service) Forms(ctx context.Context, status string) ([]Form, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)
	if err := s.store.seedDefaultsIfEmpty(ctx, tid, uid); err != nil {
		return nil, wrap(err)
	}
	list, err := s.store.forms(ctx, tid, status)
	return list, wrap(err)
}

func (s *Service) FormByID(ctx context.Context, formID string) (Form, error) {
	tid := reqctx.TenantID(ctx)
	f, err := s.store.formByID(ctx, tid, formID)
	return f, wrap(err)
}

func (s *Service) CreateForm(ctx context.Context, in CreateFormInput) (Form, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)

	title := strings.TrimSpace(in.Title)
	if title == "" {
		return Form{}, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}

	status := in.Status
	if status == "" {
		status = "published"
	}

	settings := FormSettings{
		IsPublic:       false,
		AllowMultiple:  false,
		RequireLogin:   true,
		NotifyOnSubmit: true,
		SubmitButton:   "Gửi câu trả lời",
	}
	if in.Settings != nil {
		settings = *in.Settings
	}

	f := Form{
		ID:            id.New(),
		TenantID:      tid,
		CreatorID:     uid,
		Title:         title,
		Description:   strings.TrimSpace(in.Description),
		Schema:        in.Schema,
		Settings:      settings,
		Status:        status,
		ResponseCount: 0,
		CreatedAt:     time.Now(),
		UpdatedAt:     time.Now(),
	}

	if f.Schema == nil {
		f.Schema = []FormField{}
	}

	if err := s.store.insertForm(ctx, f); err != nil {
		return Form{}, wrap(err)
	}
	return s.FormByID(ctx, f.ID)
}

func (s *Service) UpdateForm(ctx context.Context, formID string, in UpdateFormInput) (Form, error) {
	tid := reqctx.TenantID(ctx)
	f, err := s.store.formByID(ctx, tid, formID)
	if err != nil {
		return Form{}, wrap(err)
	}

	if !s.isAdminOrCreator(ctx, f.CreatorID) {
		return Form{}, apperr.Forbidden
	}

	if in.Title != nil {
		t := strings.TrimSpace(*in.Title)
		if t != "" {
			f.Title = t
		}
	}
	if in.Description != nil {
		f.Description = strings.TrimSpace(*in.Description)
	}
	if in.Schema != nil {
		f.Schema = in.Schema
	}
	if in.Settings != nil {
		linked := f.Settings.BaseTableID
		f.Settings = *in.Settings
		f.Settings.BaseTableID = linked
	}
	if in.Status != nil && *in.Status != "" {
		f.Status = *in.Status
	}

	if err := s.store.updateForm(ctx, f); err != nil {
		return Form{}, wrap(err)
	}
	return s.FormByID(ctx, formID)
}

func (s *Service) DeleteForm(ctx context.Context, formID string) error {
	tid := reqctx.TenantID(ctx)
	f, err := s.store.formByID(ctx, tid, formID)
	if err != nil {
		return wrap(err)
	}
	if !s.isAdminOrCreator(ctx, f.CreatorID) {
		return apperr.Forbidden
	}
	return wrap(s.store.deleteForm(ctx, tid, formID))
}

func (s *Service) SubmitResponse(ctx context.Context, formID string, in SubmitResponseInput) (FormResponse, error) {
	tid := reqctx.TenantID(ctx)
	uid := reqctx.UserID(ctx)

	f, err := s.store.formByID(ctx, tid, formID)
	if err != nil {
		return FormResponse{}, wrap(err)
	}

	if f.Status != "published" {
		return FormResponse{}, apperr.Conflict.WithCause(fmt.Errorf("form is not accepting responses (status: %s)", f.Status))
	}

	if f.Settings.RequireLogin && uid == "" {
		return FormResponse{}, apperr.Unauthorized
	}

	if err := validateAnswers(f.Schema, in.Answers); err != nil {
		return FormResponse{}, err
	}

	// Validate required fields
	for _, field := range f.Schema {
		if field.Required {
			val, ok := in.Answers[field.ID]
			if !ok || val == nil || fmt.Sprint(val) == "" {
				return FormResponse{}, apperr.Validation.WithFields(map[string]any{
					field.ID: fmt.Sprintf("trường '%s' là bắt buộc", field.Label),
				})
			}
		}
	}

	var respID *string
	if uid != "" {
		respID = &uid
	}

	resp := FormResponse{
		ID:              id.New(),
		TenantID:        tid,
		FormID:          formID,
		RespondentID:    respID,
		RespondentName:  in.RespondentName,
		RespondentEmail: in.RespondentEmail,
		Answers:         in.Answers,
		CreatedAt:       time.Now(),
	}

	// "One response per user" is a check-then-write: count, then insert. Serialise per (form, user)
	// so a double-submit cannot slip two rows through.
	insert := func(st *store) error {
		if !f.Settings.AllowMultiple && uid != "" {
			cnt, err := st.userResponseCount(ctx, tid, formID, uid)
			if err != nil {
				return wrap(err)
			}
			if cnt > 0 {
				return apperr.Conflict.WithCause(errors.New("bạn đã nộp câu trả lời cho biểu mẫu này rồi"))
			}
		}
		return wrap(st.insertResponse(ctx, resp))
	}
	var insErr error
	if !f.Settings.AllowMultiple && uid != "" {
		insErr = pglock.Tx(ctx, s.pool, "form:"+formID+":"+uid, func(tx pgx.Tx) error { return insert(s.store.with(tx)) })
	} else {
		insErr = insert(s.store)
	}
	if insErr != nil {
		return FormResponse{}, wrap(insErr)
	}

	// Notify creator if configured
	if f.Settings.NotifyOnSubmit && s.notify != nil && f.CreatorID != "" && f.CreatorID != uid {
		_ = s.notify.Notify(ctx, tid, []string{f.CreatorID}, "form.resp."+resp.ID, "form.submitted",
			"Phản hồi mới: "+f.Title,
			"Có câu trả lời mới vừa được gửi vào biểu mẫu của bạn.",
			resp.ID, map[string]any{"form_id": f.ID, "response_id": resp.ID})
	}
	s.afterSubmit(ctx, f, resp)

	return resp, nil
}

func (s *Service) Responses(ctx context.Context, formID string) ([]FormResponse, error) {
	tid := reqctx.TenantID(ctx)
	f, err := s.store.formByID(ctx, tid, formID)
	if err != nil {
		return nil, wrap(err)
	}
	if !s.isAdminOrCreator(ctx, f.CreatorID) {
		return nil, apperr.Forbidden
	}
	resps, err := s.store.responses(ctx, tid, formID)
	return resps, wrap(err)
}

func (s *Service) Stats(ctx context.Context, formID string) (FormStats, error) {
	tid := reqctx.TenantID(ctx)
	f, err := s.store.formByID(ctx, tid, formID)
	if err != nil {
		return FormStats{}, wrap(err)
	}
	if !s.isAdminOrCreator(ctx, f.CreatorID) {
		return FormStats{}, apperr.Forbidden
	}

	resps, err := s.store.responses(ctx, tid, formID)
	if err != nil {
		return FormStats{}, wrap(err)
	}

	stats := FormStats{
		TotalResponses: len(resps),
		Fields:         make([]FieldStat, 0, len(f.Schema)),
	}

	for _, field := range f.Schema {
		fs := FieldStat{
			FieldID: field.ID,
			Label:   field.Label,
			Type:    field.Type,
		}

		if field.Type == "single_choice" || field.Type == "multiple_choice" {
			fs.OptionCounts = make(map[string]int)
			for _, opt := range field.Options {
				fs.OptionCounts[opt] = 0
			}
		}

		var numericSum float64
		var numericCount int

		for _, r := range resps {
			val, exists := r.Answers[field.ID]
			if !exists || val == nil {
				continue
			}
			fs.TotalAnswers++

			switch field.Type {
			case "single_choice":
				sVal := fmt.Sprint(val)
				fs.OptionCounts[sVal]++
			case "multiple_choice":
				if arr, ok := val.([]any); ok {
					for _, item := range arr {
						fs.OptionCounts[fmt.Sprint(item)]++
					}
				}
			case "rating", "number":
				switch n := val.(type) {
				case float64:
					numericSum += n
					numericCount++
				case int:
					numericSum += float64(n)
					numericCount++
				}
			}
		}

		if numericCount > 0 {
			avg := numericSum / float64(numericCount)
			fs.Average = &avg
		}

		stats.Fields = append(stats.Fields, fs)
	}

	return stats, nil
}
