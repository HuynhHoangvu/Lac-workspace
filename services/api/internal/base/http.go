package base

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

// ── DTOs ──────────────────────────────────────────────────────────────────

type nameIconReq struct {
	Name string  `json:"name" validate:"required,min=1,max=120"`
	Icon *string `json:"icon" validate:"omitempty,max=16"`
}
type createTableReq struct {
	Name string `json:"name" validate:"omitempty,max=120"`
}
type fieldReq struct {
	Name   string          `json:"name" validate:"required,min=1,max=120"`
	Type   string          `json:"type" validate:"omitempty"`
	Config json.RawMessage `json:"config"`
}
type viewReq struct {
	Name   string          `json:"name" validate:"required,min=1,max=120"`
	Type   string          `json:"type" validate:"omitempty"`
	Config json.RawMessage `json:"config"`
}
type recordReq struct {
	Data json.RawMessage `json:"data" validate:"required"`
}

type baseDTO struct {
	ID   string  `json:"id"`
	Name string  `json:"name"`
	Icon *string `json:"icon"`
}
type tableDTO struct {
	ID     string  `json:"id"`
	BaseID string  `json:"base_id"`
	Name   string  `json:"name"`
	Pos    float64 `json:"position"`
}
type fieldDTO struct {
	ID        string          `json:"id"`
	TableID   string          `json:"table_id"`
	Name      string          `json:"name"`
	Type      string          `json:"type"`
	Config    json.RawMessage `json:"config"`
	Pos       float64         `json:"position"`
	IsPrimary bool            `json:"is_primary"`
}
type viewDTO struct {
	ID      string          `json:"id"`
	TableID string          `json:"table_id"`
	Name    string          `json:"name"`
	Type    string          `json:"type"`
	Config  json.RawMessage `json:"config"`
	Pos     float64         `json:"position"`
}
type recordDTO struct {
	ID   string          `json:"id"`
	Data json.RawMessage `json:"data"`
	Pos  float64         `json:"position"`
}

func toFieldDTO(f Field) fieldDTO {
	return fieldDTO{ID: f.ID, TableID: f.TableID, Name: f.Name, Type: f.Type,
		Config: f.Config, Pos: f.Position, IsPrimary: f.IsPrimary}
}
func toViewDTO(v View) viewDTO {
	return viewDTO{ID: v.ID, TableID: v.TableID, Name: v.Name, Type: v.Type, Config: v.Config, Pos: v.Position}
}
func toRecordDTO(r Record) recordDTO {
	return recordDTO{ID: r.ID, Data: r.Data, Pos: r.Position}
}

// ── handlers ──────────────────────────────────────────────────────────────

func (h *handler) listBases(w http.ResponseWriter, r *http.Request) {
	bs, err := h.svc.ListBases(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]baseDTO, 0, len(bs))
	for _, b := range bs {
		out = append(out, baseDTO{ID: b.ID, Name: b.Name, Icon: b.Icon})
	}
	httpx.OK(w, out)
}

func (h *handler) createBase(w http.ResponseWriter, r *http.Request) {
	var in nameIconReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	b, err := h.svc.CreateBase(r.Context(), in.Name, in.Icon)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, baseDTO{ID: b.ID, Name: b.Name, Icon: b.Icon})
}

func (h *handler) getBase(w http.ResponseWriter, r *http.Request) {
	b, err := h.svc.GetBase(r.Context(), chi.URLParam(r, "baseID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, baseDTO{ID: b.ID, Name: b.Name, Icon: b.Icon})
}

func (h *handler) listTables(w http.ResponseWriter, r *http.Request) {
	ts, err := h.svc.ListTables(r.Context(), chi.URLParam(r, "baseID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]tableDTO, 0, len(ts))
	for _, t := range ts {
		out = append(out, tableDTO{ID: t.ID, BaseID: t.BaseID, Name: t.Name, Pos: t.Position})
	}
	httpx.OK(w, out)
}

func (h *handler) createTable(w http.ResponseWriter, r *http.Request) {
	var in createTableReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	t, f, v, err := h.svc.CreateTable(r.Context(), chi.URLParam(r, "baseID"), in.Name)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, map[string]any{
		"table": tableDTO{ID: t.ID, BaseID: t.BaseID, Name: t.Name, Pos: t.Position},
		"field": toFieldDTO(f),
		"view":  toViewDTO(v),
	})
}

func (h *handler) listFields(w http.ResponseWriter, r *http.Request) {
	fs, err := h.svc.ListFields(r.Context(), chi.URLParam(r, "tableID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]fieldDTO, 0, len(fs))
	for _, f := range fs {
		out = append(out, toFieldDTO(f))
	}
	httpx.OK(w, out)
}

func (h *handler) createField(w http.ResponseWriter, r *http.Request) {
	var in fieldReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	f, err := h.svc.CreateField(r.Context(), chi.URLParam(r, "tableID"), in.Name, in.Type, in.Config)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toFieldDTO(f))
}

func (h *handler) updateField(w http.ResponseWriter, r *http.Request) {
	var in fieldReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	f, err := h.svc.UpdateField(r.Context(), chi.URLParam(r, "fieldID"), in.Name, in.Config)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toFieldDTO(f))
}

func (h *handler) deleteField(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteField(r.Context(), chi.URLParam(r, "fieldID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listViews(w http.ResponseWriter, r *http.Request) {
	vs, err := h.svc.ListViews(r.Context(), chi.URLParam(r, "tableID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]viewDTO, 0, len(vs))
	for _, v := range vs {
		out = append(out, toViewDTO(v))
	}
	httpx.OK(w, out)
}

func (h *handler) createView(w http.ResponseWriter, r *http.Request) {
	var in viewReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	v, err := h.svc.CreateView(r.Context(), chi.URLParam(r, "tableID"), in.Name, in.Type, in.Config)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toViewDTO(v))
}

func (h *handler) updateView(w http.ResponseWriter, r *http.Request) {
	var in viewReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	v, err := h.svc.UpdateView(r.Context(), chi.URLParam(r, "viewID"), in.Name, in.Config)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toViewDTO(v))
}

func (h *handler) viewRecords(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	recs, v, err := h.svc.QueryRecords(r.Context(), chi.URLParam(r, "viewID"), limit, offset)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]recordDTO, 0, len(recs))
	for _, rec := range recs {
		out = append(out, toRecordDTO(rec))
	}
	httpx.Page(w, out, map[string]any{"view": toViewDTO(v), "count": len(out)})
}

func (h *handler) createRecord(w http.ResponseWriter, r *http.Request) {
	var in recordReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	rec, err := h.svc.CreateRecord(r.Context(), chi.URLParam(r, "tableID"), in.Data)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toRecordDTO(rec))
}

func (h *handler) updateRecord(w http.ResponseWriter, r *http.Request) {
	var in recordReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	rec, err := h.svc.UpdateRecord(r.Context(), chi.URLParam(r, "recordID"), in.Data)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toRecordDTO(rec))
}

func (h *handler) deleteRecord(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteRecord(r.Context(), chi.URLParam(r, "recordID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) routes(r chi.Router) {
	r.Get("/bases", h.listBases)
	r.Post("/bases", h.createBase)
	r.Get("/bases/{baseID}", h.getBase)
	r.Get("/bases/{baseID}/tables", h.listTables)
	r.Post("/bases/{baseID}/tables", h.createTable)

	r.Get("/tables/{tableID}/fields", h.listFields)
	r.Post("/tables/{tableID}/fields", h.createField)
	r.Patch("/fields/{fieldID}", h.updateField)
	r.Delete("/fields/{fieldID}", h.deleteField)

	r.Get("/tables/{tableID}/views", h.listViews)
	r.Post("/tables/{tableID}/views", h.createView)
	r.Patch("/views/{viewID}", h.updateView)
	r.Get("/views/{viewID}/records", h.viewRecords)

	r.Post("/tables/{tableID}/records", h.createRecord)
	r.Patch("/records/{recordID}", h.updateRecord)
	r.Delete("/records/{recordID}", h.deleteRecord)
}
