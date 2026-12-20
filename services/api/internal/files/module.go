package files

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/infrastructure/storage"
	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/shared/httpx"
)

type Deps struct {
	DB      *pgxpool.Pool
	Storage storage.Storage
}

func New(d Deps) *Service {
	return &Service{store: &store{db: d.DB}, storage: d.Storage}
}

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "files" }

type createReq struct {
	Filename    string `json:"filename" validate:"required,min=1,max=255"`
	ContentType string `json:"content_type" validate:"omitempty,max=255"`
	SizeBytes   int64  `json:"size_bytes" validate:"required,gt=0"`
	FolderID    string `json:"folder_id" validate:"omitempty,max=128"`
	Drive       bool   `json:"drive"` // a Drive file at root; false = an attachment
}
type confirmReq struct {
	SizeBytes int64 `json:"size_bytes" validate:"gte=0"`
}
type createFolderReq struct {
	ParentID string `json:"parent_id" validate:"omitempty,max=128"`
	Name     string `json:"name" validate:"required,min=1,max=200"`
}
type ensurePathReq struct {
	ParentID     string   `json:"parent_id" validate:"omitempty,max=128"`
	PathSegments []string `json:"path_segments" validate:"required,min=1,max=20"`
}
type updateFolderReq struct {
	Name        *string `json:"name" validate:"omitempty,min=1,max=200"`
	ParentID    *string `json:"parent_id" validate:"omitempty,max=128"`
	ClearParent bool    `json:"clear_parent"`
}
type updateFileReq struct {
	Filename    *string `json:"filename" validate:"omitempty,min=1,max=255"`
	FolderID    *string `json:"folder_id" validate:"omitempty,max=128"`
	ClearFolder bool    `json:"clear_folder"`
}

type fileDTO struct {
	ID          string    `json:"id"`
	FolderID    *string   `json:"folder_id,omitempty"`
	Filename    string    `json:"filename"`
	ContentType string    `json:"content_type"`
	SizeBytes   int64     `json:"size_bytes"`
	Status      string    `json:"status"`
	DownloadURL string    `json:"download_url,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type folderDTO struct {
	ID        string    `json:"id"`
	ParentID  *string   `json:"parent_id,omitempty"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func dto(f File, dl string) fileDTO {
	return fileDTO{
		ID: f.ID, FolderID: f.FolderID, Filename: f.Filename, ContentType: f.ContentType,
		SizeBytes: f.SizeBytes, Status: f.Status, DownloadURL: dl,
		CreatedAt: f.CreatedAt, UpdatedAt: f.UpdatedAt,
	}
}

func folderToDTO(fl Folder) folderDTO {
	return folderDTO{
		ID: fl.ID, ParentID: fl.ParentID, Name: fl.Name,
		CreatedAt: fl.CreatedAt, UpdatedAt: fl.UpdatedAt,
	}
}

func (m *module) Routes(r chi.Router) {
	r.Route("/files", func(fr chi.Router) {
		fr.Use(m.require, m.tenant)

		fr.Get("/drive", func(w http.ResponseWriter, r *http.Request) {
			folderID := r.URL.Query().Get("folder_id")
			q := r.URL.Query().Get("q")
			res, err := m.svc.ListDrive(r.Context(), folderID, q)
			if err != nil {
				httpx.Fail(w, r, err)
				return
			}
			folders := make([]folderDTO, 0, len(res.Folders))
			for _, fl := range res.Folders {
				folders = append(folders, folderToDTO(fl))
			}
			files := make([]fileDTO, 0, len(res.Files))
			for _, f := range res.Files {
				files = append(files, dto(f, ""))
			}
			crumbs := make([]folderDTO, 0, len(res.Breadcrumbs))
			for _, fl := range res.Breadcrumbs {
				crumbs = append(crumbs, folderToDTO(fl))
			}
			httpx.OK(w, map[string]any{
				"folders":     folders,
				"files":       files,
				"breadcrumbs": crumbs,
				"stats": map[string]any{
					"total_files":    res.Stats.TotalFiles,
					"total_bytes":    res.Stats.TotalBytes,
					"max_file_bytes": maxUploadBytes,
				},
			})
		})

		fr.Post("/folders", func(w http.ResponseWriter, r *http.Request) {
			var in createFolderReq
			if err := httpx.Decode(r, &in); err != nil {
				httpx.Fail(w, r, err)
				return
			}
			fl, err := m.svc.CreateFolder(r.Context(), in.ParentID, in.Name)
			if err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.Created(w, folderToDTO(fl))
		})

		fr.Post("/folders/ensure-path", func(w http.ResponseWriter, r *http.Request) {
			var in ensurePathReq
			if err := httpx.Decode(r, &in); err != nil {
				httpx.Fail(w, r, err)
				return
			}
			fl, err := m.svc.EnsureFolderPath(r.Context(), in.ParentID, in.PathSegments)
			if err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.OK(w, folderToDTO(fl))
		})

		fr.Patch("/folders/{folderID}", func(w http.ResponseWriter, r *http.Request) {
			var in updateFolderReq
			if err := httpx.Decode(r, &in); err != nil {
				httpx.Fail(w, r, err)
				return
			}
			fl, err := m.svc.UpdateFolder(r.Context(), chi.URLParam(r, "folderID"), in.Name, in.ParentID, in.ClearParent)
			if err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.OK(w, folderToDTO(fl))
		})

		fr.Delete("/folders/{folderID}", func(w http.ResponseWriter, r *http.Request) {
			if err := m.svc.DeleteFolder(r.Context(), chi.URLParam(r, "folderID")); err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.NoContent(w)
		})

		fr.Post("/", func(w http.ResponseWriter, r *http.Request) {
			var in createReq
			if err := httpx.Decode(r, &in); err != nil {
				httpx.Fail(w, r, err)
				return
			}
			up, err := m.svc.CreatePendingUpload(r.Context(), in.Filename, in.ContentType, in.SizeBytes, in.FolderID, in.Drive)
			if err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.Created(w, map[string]any{
				"file":       dto(up.File, ""),
				"upload_url": up.UploadURL,
				"method":     up.Method,
			})
		})

		fr.Post("/{fileID}/confirm", func(w http.ResponseWriter, r *http.Request) {
			var in confirmReq
			if err := httpx.Decode(r, &in); err != nil {
				httpx.Fail(w, r, err)
				return
			}
			f, err := m.svc.Confirm(r.Context(), chi.URLParam(r, "fileID"), in.SizeBytes)
			if err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.OK(w, dto(f, ""))
		})

		fr.Get("/{fileID}", func(w http.ResponseWriter, r *http.Request) {
			f, dl, err := m.svc.Get(r.Context(), chi.URLParam(r, "fileID"))
			if err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.OK(w, dto(f, dl))
		})

		fr.Patch("/{fileID}", func(w http.ResponseWriter, r *http.Request) {
			var in updateFileReq
			if err := httpx.Decode(r, &in); err != nil {
				httpx.Fail(w, r, err)
				return
			}
			f, err := m.svc.UpdateFile(r.Context(), chi.URLParam(r, "fileID"), in.Filename, in.FolderID, in.ClearFolder)
			if err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.OK(w, dto(f, ""))
		})

		fr.Delete("/{fileID}", func(w http.ResponseWriter, r *http.Request) {
			if err := m.svc.DeleteFile(r.Context(), chi.URLParam(r, "fileID")); err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.NoContent(w)
		})
	})
}
