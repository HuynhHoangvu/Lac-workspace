// Package base is Smart Base / Bitable: a flexible database with dynamic fields
// and multiple views over the same records (blueprint §17-19).
//
// Access model (MVP): a base is visible to the whole workspace. Any member may
// read; OWNER/ADMIN/MEMBER may write; GUEST is read-only. Row/base-level ACLs
// come later.
package base

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/reqctx"
)

type Service struct {
	store *store
	bus   *events.Bus
}

func (s *Service) emit(ctx context.Context, typ, tableID, recordID string) {
	if s.bus == nil {
		return
	}
	s.bus.Publish(ctx, events.Event{
		Type: typ, TenantID: reqctx.TenantID(ctx),
		Payload: map[string]any{"id": recordID, "table_id": tableID},
	})
}

var fieldTypes = map[string]bool{
	"TEXT": true, "LONG_TEXT": true, "NUMBER": true, "BOOLEAN": true,
	"DATE": true, "DATETIME": true, "SINGLE_SELECT": true, "MULTI_SELECT": true,
	"USER": true, "USERS": true, "URL": true, "EMAIL": true, "PHONE": true,
}

func role(ctx context.Context) string {
	if t, ok := reqctx.TenantFrom(ctx); ok {
		return t.Role
	}
	return ""
}

func assertWrite(ctx context.Context) error {
	if role(ctx) == "GUEST" || role(ctx) == "" {
		return apperr.Forbidden
	}
	return nil
}

// ── bases ─────────────────────────────────────────────────────────────────

func (s *Service) CreateBase(ctx context.Context, name string, icon *string) (Base, error) {
	if err := assertWrite(ctx); err != nil {
		return Base{}, err
	}
	if strings.TrimSpace(name) == "" {
		return Base{}, apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	return s.store.createBase(ctx, reqctx.TenantID(ctx), name, icon, reqctx.UserID(ctx))
}

func (s *Service) ListBases(ctx context.Context) ([]Base, error) {
	return s.store.listBases(ctx, reqctx.TenantID(ctx))
}

func (s *Service) GetBase(ctx context.Context, baseID string) (Base, error) {
	return s.store.baseByID(ctx, reqctx.TenantID(ctx), baseID)
}

// ── tables ────────────────────────────────────────────────────────────────

func (s *Service) CreateTable(ctx context.Context, baseID, name string) (Table, Field, View, error) {
	if err := assertWrite(ctx); err != nil {
		return Table{}, Field{}, View{}, err
	}
	if strings.TrimSpace(name) == "" {
		name = "Table"
	}
	return s.store.createTable(ctx, reqctx.TenantID(ctx), baseID, name)
}

func (s *Service) ListTables(ctx context.Context, baseID string) ([]Table, error) {
	if _, err := s.store.baseByID(ctx, reqctx.TenantID(ctx), baseID); err != nil {
		return nil, err
	}
	return s.store.listTables(ctx, reqctx.TenantID(ctx), baseID)
}

// ── fields ────────────────────────────────────────────────────────────────

func (s *Service) CreateField(ctx context.Context, tableID, name, ftype string, config json.RawMessage) (Field, error) {
	if err := assertWrite(ctx); err != nil {
		return Field{}, err
	}
	ftype = strings.ToUpper(strings.TrimSpace(ftype))
	if !fieldTypes[ftype] {
		return Field{}, apperr.Validation.WithFields(map[string]any{"type": "unsupported field type"})
	}
	if strings.TrimSpace(name) == "" {
		return Field{}, apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	if _, err := s.store.tableByID(ctx, reqctx.TenantID(ctx), tableID); err != nil {
		return Field{}, err
	}
	if len(config) == 0 {
		config = json.RawMessage("{}")
	}
	return s.store.createField(ctx, reqctx.TenantID(ctx), tableID, name, ftype, config)
}

func (s *Service) ListFields(ctx context.Context, tableID string) ([]Field, error) {
	if _, err := s.store.tableByID(ctx, reqctx.TenantID(ctx), tableID); err != nil {
		return nil, err
	}
	return s.store.listFields(ctx, reqctx.TenantID(ctx), tableID)
}

func (s *Service) UpdateField(ctx context.Context, fieldID, name string, config json.RawMessage) (Field, error) {
	if err := assertWrite(ctx); err != nil {
		return Field{}, err
	}
	if len(config) == 0 {
		config = json.RawMessage("{}")
	}
	return s.store.updateField(ctx, reqctx.TenantID(ctx), fieldID, name, config)
}

func (s *Service) DeleteField(ctx context.Context, fieldID string) error {
	if err := assertWrite(ctx); err != nil {
		return err
	}
	return s.store.deleteField(ctx, reqctx.TenantID(ctx), fieldID)
}

// ── views ─────────────────────────────────────────────────────────────────

func (s *Service) CreateView(ctx context.Context, tableID, name, vtype string, config json.RawMessage) (View, error) {
	if err := assertWrite(ctx); err != nil {
		return View{}, err
	}
	vtype = strings.ToUpper(strings.TrimSpace(vtype))
	if vtype != "GRID" && vtype != "KANBAN" {
		return View{}, apperr.Validation.WithFields(map[string]any{"type": "GRID|KANBAN"})
	}
	if _, err := s.store.tableByID(ctx, reqctx.TenantID(ctx), tableID); err != nil {
		return View{}, err
	}
	if len(config) == 0 {
		config = json.RawMessage("{}")
	}
	return s.store.createView(ctx, reqctx.TenantID(ctx), tableID, name, vtype, config)
}

func (s *Service) ListViews(ctx context.Context, tableID string) ([]View, error) {
	if _, err := s.store.tableByID(ctx, reqctx.TenantID(ctx), tableID); err != nil {
		return nil, err
	}
	return s.store.listViews(ctx, reqctx.TenantID(ctx), tableID)
}

func (s *Service) UpdateView(ctx context.Context, viewID, name string, config json.RawMessage) (View, error) {
	if err := assertWrite(ctx); err != nil {
		return View{}, err
	}
	if len(config) == 0 {
		config = json.RawMessage("{}")
	}
	return s.store.updateView(ctx, reqctx.TenantID(ctx), viewID, name, config)
}

// ── records ───────────────────────────────────────────────────────────────

func (s *Service) CreateRecord(ctx context.Context, tableID string, data json.RawMessage) (Record, error) {
	if err := assertWrite(ctx); err != nil {
		return Record{}, err
	}
	if _, err := s.store.tableByID(ctx, reqctx.TenantID(ctx), tableID); err != nil {
		return Record{}, err
	}
	if len(data) == 0 {
		data = json.RawMessage("{}")
	}
	data, err := s.clean(ctx, tableID, data)
	if err != nil {
		return Record{}, err
	}
	rec, err := s.store.createRecord(ctx, reqctx.TenantID(ctx), tableID, data, reqctx.UserID(ctx))
	if err == nil {
		s.emit(ctx, "record.created", tableID, rec.ID)
	}
	return rec, err
}

func (s *Service) UpdateRecord(ctx context.Context, recordID string, data json.RawMessage) (Record, error) {
	if err := assertWrite(ctx); err != nil {
		return Record{}, err
	}
	if len(data) == 0 {
		return Record{}, apperr.Validation.WithFields(map[string]any{"data": "empty"})
	}
	tableID, err := s.store.recordTable(ctx, reqctx.TenantID(ctx), recordID)
	if err != nil {
		return Record{}, err
	}
	if data, err = s.clean(ctx, tableID, data); err != nil {
		return Record{}, err
	}
	rec, err := s.store.updateRecord(ctx, reqctx.TenantID(ctx), recordID, data)
	if err == nil {
		s.emit(ctx, "record.updated", rec.TableID, rec.ID)
	}
	return rec, err
}

func (s *Service) DeleteRecord(ctx context.Context, recordID string) error {
	if err := assertWrite(ctx); err != nil {
		return err
	}
	return s.store.deleteRecord(ctx, reqctx.TenantID(ctx), recordID)
}

// clean validates record data against the table's fields.
func (s *Service) clean(ctx context.Context, tableID string, data json.RawMessage) (json.RawMessage, error) {
	fields, err := s.store.listFields(ctx, reqctx.TenantID(ctx), tableID)
	if err != nil {
		return nil, err
	}
	return cleanData(data, fields)
}

// QueryRecords returns the records for a view with its filter + sort applied.
// The same underlying rows serve every view — no duplication (blueprint §19).
func (s *Service) QueryRecords(ctx context.Context, viewID string, limit, offset int) ([]Record, View, error) {
	tenantID := reqctx.TenantID(ctx)
	v, err := s.store.viewByID(ctx, tenantID, viewID)
	if err != nil {
		return nil, View{}, err
	}
	fields, err := s.store.listFields(ctx, tenantID, v.TableID)
	if err != nil {
		return nil, View{}, err
	}
	types := make(map[string]string, len(fields))
	for _, f := range fields {
		types[f.ID] = f.Type
	}
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	if offset < 0 {
		offset = 0
	}
	recs, err := s.store.queryRecords(ctx, tenantID, v.TableID, parseViewConfig(v.Config), types, limit, offset)
	return recs, v, err
}
