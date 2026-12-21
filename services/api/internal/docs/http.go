package docs

import (
	"encoding/base64"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/doctree"
	"github.com/lark-platform/api/shared/httpx"
)

type handler struct {
	svc        *Service
	sidecarURL string // realtime sidecar ws URL handed to clients
}

// ── DTOs ──────────────────────────────────────────────────────────────────

type createSpaceReq struct {
	Name string  `json:"name" validate:"required,min=1,max=120"`
	Icon *string `json:"icon" validate:"omitempty,max=16"`
}
type createDocReq struct {
	Title      string  `json:"title" validate:"omitempty,max=200"`
	Icon       *string `json:"icon" validate:"omitempty,max=16"`
	SpaceID    *string `json:"space_id" validate:"omitempty"`
	ParentID   *string `json:"parent_id" validate:"omitempty"`
	FolderID   *string `json:"folder_id" validate:"omitempty"`
	Visibility string  `json:"visibility" validate:"omitempty,oneof=workspace private"`
}
type updateDocReq struct {
	Title      string  `json:"title" validate:"omitempty,max=200"`
	Icon       *string `json:"icon" validate:"omitempty,max=16"`
	Visibility string  `json:"visibility" validate:"omitempty,oneof=workspace private"`
}
type saveContentReq struct {
	Text         string `json:"text"`
	YdocStateB64 string `json:"ydoc_state_b64" validate:"omitempty"`
}
type grantReq struct {
	UserID string `json:"user_id" validate:"required"`
	Action string `json:"action" validate:"required,oneof=read write view comment edit manage"`
}

type spaceDTO struct {
	ID   string  `json:"id"`
	Name string  `json:"name"`
	Icon *string `json:"icon"`
}
type docDTO struct {
	ID         string     `json:"id"`
	SpaceID    *string    `json:"space_id"`
	ParentID   *string    `json:"parent_id"`
	FolderID   *string    `json:"folder_id"`
	Title      string     `json:"title"`
	Icon       *string    `json:"icon"`
	Visibility string     `json:"visibility"`
	CreatedBy  string     `json:"created_by"`
	UpdatedAt  time.Time  `json:"updated_at"`
	ArchivedAt *time.Time `json:"archived_at"`
	MyAccess   string     `json:"my_access,omitempty"`
}

func toDocDTO(d Document) docDTO {
	return docDTO{
		ID: d.ID, SpaceID: d.SpaceID, ParentID: d.ParentID, FolderID: d.FolderID, Title: d.Title,
		Icon: d.Icon, Visibility: d.Visibility, CreatedBy: d.CreatedBy, UpdatedAt: d.UpdatedAt,
		ArchivedAt: d.ArchivedAt,
	}
}

// ── handlers ──────────────────────────────────────────────────────────────

func (h *handler) listSpaces(w http.ResponseWriter, r *http.Request) {
	sps, err := h.svc.ListSpaces(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]spaceDTO, 0, len(sps))
	for _, s := range sps {
		out = append(out, spaceDTO{ID: s.ID, Name: s.Name, Icon: s.Icon})
	}
	httpx.OK(w, out)
}

func (h *handler) createSpace(w http.ResponseWriter, r *http.Request) {
	var in createSpaceReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	s, err := h.svc.CreateSpace(r.Context(), in.Name, in.Icon)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, spaceDTO{ID: s.ID, Name: s.Name, Icon: s.Icon})
}

func (h *handler) listTree(w http.ResponseWriter, r *http.Request) {
	docs, err := h.svc.ListTree(r.Context(), r.URL.Query().Get("space_id"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]docDTO, 0, len(docs))
	for _, d := range docs {
		out = append(out, toDocDTO(d))
	}
	httpx.OK(w, out)
}

func (h *handler) createDoc(w http.ResponseWriter, r *http.Request) {
	var in createDocReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	d, err := h.svc.CreateDocument(r.Context(), CreateDocInput(in))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toDocDTO(d))
}

func (h *handler) getDoc(w http.ResponseWriter, r *http.Request) {
	d, level, err := h.svc.GetDocumentWithLevel(r.Context(), chi.URLParam(r, "docID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := toDocDTO(d)
	out.MyAccess = doctree.Names[level]
	httpx.OK(w, out)
}

func (h *handler) listVersions(w http.ResponseWriter, r *http.Request) {
	vs, err := h.svc.Versions(r.Context(), chi.URLParam(r, "docID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	type versionDTO struct {
		ID        string    `json:"id"`
		SavedBy   *string   `json:"saved_by"`
		SavedName string    `json:"saved_by_name"`
		CreatedAt time.Time `json:"created_at"`
	}
	out := make([]versionDTO, 0, len(vs))
	for _, v := range vs {
		out = append(out, versionDTO(v))
	}
	httpx.OK(w, out)
}

func (h *handler) versionState(w http.ResponseWriter, r *http.Request) {
	b, err := h.svc.VersionState(r.Context(), chi.URLParam(r, "docID"), chi.URLParam(r, "versionID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"ydoc_state_b64": base64.StdEncoding.EncodeToString(b)})
}

func (h *handler) updateDoc(w http.ResponseWriter, r *http.Request) {
	var in updateDocReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	d, err := h.svc.UpdateDocument(r.Context(), chi.URLParam(r, "docID"), UpdateDocInput(in))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toDocDTO(d))
}

func (h *handler) archiveDoc(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.ArchiveDocument(r.Context(), chi.URLParam(r, "docID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) saveContent(w http.ResponseWriter, r *http.Request) {
	var in saveContentReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var ydoc []byte
	if in.YdocStateB64 != "" {
		b, err := base64.StdEncoding.DecodeString(in.YdocStateB64)
		if err != nil {
			httpx.Fail(w, r, apperr.BadRequest.WithFields(map[string]any{"ydoc_state_b64": "invalid base64"}))
			return
		}
		ydoc = b
	}
	if err := h.svc.SaveContent(r.Context(), chi.URLParam(r, "docID"), in.Text, ydoc); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) grant(w http.ResponseWriter, r *http.Request) {
	var in grantReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.Grant(r.Context(), chi.URLParam(r, "docID"), in.UserID, in.Action); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) collabToken(w http.ResponseWriter, r *http.Request) {
	tok, err := h.svc.IssueCollabToken(r.Context(), chi.URLParam(r, "docID"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"token": tok, "sidecar_url": h.sidecarURL})
}

func (h *handler) search(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	hits, err := h.svc.Search(r.Context(), r.URL.Query().Get("q"), limit)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	type hitDTO struct {
		docDTO
		Rank float32 `json:"rank"`
	}
	out := make([]hitDTO, 0, len(hits))
	for _, hh := range hits {
		out = append(out, hitDTO{docDTO: toDocDTO(hh.Document), Rank: hh.Rank})
	}
	httpx.OK(w, out)
}

// ── internal sidecar endpoints (collab-token auth, no session) ─────────────

type verifyReq struct {
	Token string `json:"token" validate:"required"`
}
type saveYdocReq struct {
	Token        string `json:"token" validate:"required"`
	YdocStateB64 string `json:"ydoc_state_b64" validate:"required"`
	Text         string `json:"text"`
}

func (h *handler) collabVerify(w http.ResponseWriter, r *http.Request) {
	var in verifyReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	c, err := h.svc.VerifyCollabToken(r.Context(), in.Token)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{
		"user_id": c.UserID, "document_id": c.DocumentID,
		"tenant_id": c.TenantID, "can_write": c.CanWrite,
	})
}

func (h *handler) collabLoad(w http.ResponseWriter, r *http.Request) {
	b, err := h.svc.LoadYdocByToken(r.Context(), r.URL.Query().Get("token"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if len(b) == 0 {
		httpx.NoContent(w)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	_, _ = w.Write(b)
}

func (h *handler) collabSave(w http.ResponseWriter, r *http.Request) {
	var in saveYdocReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	b, err := base64.StdEncoding.DecodeString(in.YdocStateB64)
	if err != nil {
		httpx.Fail(w, r, apperr.BadRequest.WithFields(map[string]any{"ydoc_state_b64": "invalid base64"}))
		return
	}
	if err := h.svc.SaveYdocByToken(r.Context(), in.Token, b, in.Text); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}
