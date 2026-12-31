package crm

import (
	"context"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

// get, byID and with turn a service call into a handler; the path id (if any) is passed as a string.
func reply(w http.ResponseWriter, r *http.Request, v any, err error) {
	switch {
	case err != nil:
		httpx.Fail(w, r, err)
	case v == nil:
		httpx.NoContent(w)
	default:
		httpx.OK(w, v)
	}
}

func get[T any](fn func(context.Context) (T, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		v, err := fn(r.Context())
		reply(w, r, v, err)
	}
}

func byID[T any](fn func(context.Context, string) (T, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		v, err := fn(r.Context(), chi.URLParam(r, "id"))
		reply(w, r, v, err)
	}
}

// with decodes and validates the body first.
func with[B, T any](fn func(ctx context.Context, id string, body B) (T, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body B
		if err := httpx.Decode(r, &body); err != nil {
			httpx.Fail(w, r, err)
			return
		}
		v, err := fn(r.Context(), chi.URLParam(r, "id"), body)
		reply(w, r, v, err)
	}
}

type versionReq struct {
	Version int `json:"version" validate:"required"`
}

type dealReq struct {
	Title string `json:"title" validate:"max=200"`
	Value int64  `json:"value" validate:"min=0,max=1000000000000000"`
}

type assignReq struct {
	CustomerIDs []string `json:"customer_ids" validate:"required,min=1,max=500"`
	OwnerID     string   `json:"owner_id" validate:"required,max=64"`
}

type handReq struct {
	From string `json:"from" validate:"required,max=64"`
	To   string `json:"to" validate:"required,max=64"`
}

type importReq struct {
	Rows    []ImportRow `json:"rows" validate:"required,min=1,max=1000"`
	OwnerID string      `json:"owner_id" validate:"max=64"`
	DryRun  bool        `json:"dry_run"`
}

type policyReq struct {
	Policy Policy `json:"policy"`
	DryRun bool   `json:"dry_run"`
}

type stagesReq struct {
	Stages []Stage `json:"stages" validate:"required"`
}

type templateReq struct {
	Template string `json:"template" validate:"required"`
}

type roleReq struct {
	Role string `json:"role" validate:"omitempty,oneof=seller lead viewer"`
}

type targetReq struct {
	Month  string `json:"month" validate:"required,len=7"`
	Amount int64  `json:"amount" validate:"min=0,max=1000000000000000"`
}

func routes(r chi.Router, s *Service) {
	r.Get("/me", get(s.Me))
	r.Get("/summary", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Summary(r.Context(), r.URL.Query().Get("month"))
		reply(w, r, v, err)
	})
	r.Get("/search", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Search(r.Context(), r.URL.Query().Get("q"))
		reply(w, r, v, err)
	})

	r.Get("/deals", get(s.Board))
	r.Get("/deals/{id}", byID(s.DealPage))
	r.Patch("/deals/{id}", with(s.UpdateDeal))
	r.Post("/deals/{id}/move", with(s.Move))
	r.Post("/deals/{id}/lose", with(s.Lose))
	r.Post("/deals/{id}/reopen", with(func(ctx context.Context, id string, b versionReq) (Deal, error) { return s.Reopen(ctx, id, b.Version) }))
	r.Post("/deals/{id}/notes", with(s.AddNote))
	r.Get("/deals/{id}/readers", byID(s.Readers))
	r.Post("/deals/{id}/files", with(s.AttachFile))
	r.Get("/deals/{id}/files/{fileID}", func(w http.ResponseWriter, r *http.Request) {
		url, err := s.FileURL(r.Context(), chi.URLParam(r, "id"), chi.URLParam(r, "fileID"))
		reply(w, r, map[string]string{"url": url}, err)
	})
	r.Post("/deals/{id}/calls", with(s.LogCall))
	r.Post("/deals/{id}/tasks", with(s.AddTask))
	r.Post("/deals/{id}/meetings", with(s.Meet))
	r.Post("/tasks/{id}/done", byID(s.FinishTask))
	r.Post("/tasks/hand-over", with(func(ctx context.Context, _ string, b handReq) (map[string]int, error) {
		n, err := s.HandTasks(ctx, b.From, b.To)
		return map[string]int{"moved": n}, err
	}))

	r.Get("/phone", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.CheckPhone(r.Context(), r.URL.Query().Get("number"))
		reply(w, r, v, err)
	})
	r.Post("/customers", with(func(ctx context.Context, _ string, b NewCustomer) (Deal, error) { return s.CreateCustomer(ctx, b) }))
	r.Put("/customers/{id}", with(s.UpdateCustomer))
	r.Delete("/customers/{id}", func(w http.ResponseWriter, r *http.Request) {
		reply(w, r, nil, s.DeleteCustomer(r.Context(), chi.URLParam(r, "id")))
	})
	r.Post("/customers/{id}/restore", func(w http.ResponseWriter, r *http.Request) {
		reply(w, r, nil, s.Restore(r.Context(), chi.URLParam(r, "id")))
	})
	r.Post("/customers/{id}/deals", with(func(ctx context.Context, id string, b dealReq) (Deal, error) {
		return s.AddDeal(ctx, id, b.Title, b.Value)
	}))
	r.Post("/customers/{id}/contacts", with(s.AddContact))
	r.Delete("/customers/{id}/contacts/{contactID}", func(w http.ResponseWriter, r *http.Request) {
		reply(w, r, nil, s.DeleteContact(r.Context(), chi.URLParam(r, "id"), chi.URLParam(r, "contactID")))
	})
	r.Get("/trash", get(s.Trash))
	r.Post("/assign", with(func(ctx context.Context, _ string, b assignReq) (map[string]int, error) {
		n, err := s.Assign(ctx, b.CustomerIDs, b.OwnerID)
		return map[string]int{"moved": n}, err
	}))
	r.Post("/import", with(func(ctx context.Context, _ string, b importReq) (ImportResult, error) {
		return s.Import(ctx, b.Rows, b.OwnerID, b.DryRun)
	}))
	r.Get("/export", func(w http.ResponseWriter, r *http.Request) {
		write, err := s.Export(r.Context())
		if err != nil {
			httpx.Fail(w, r, err)
			return
		}
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="khach-hang.csv"`)
		_ = write(w)
	})

	r.Get("/policy", get(s.GetPolicy))
	r.Put("/policy", with(func(ctx context.Context, _ string, b policyReq) (PolicyView, error) {
		return s.SetPolicy(ctx, b.Policy, b.DryRun)
	}))
	r.Put("/stages", with(func(ctx context.Context, _ string, b stagesReq) ([]Stage, error) { return s.SaveStages(ctx, b.Stages) }))
	r.Post("/stages/template", with(func(ctx context.Context, _ string, b templateReq) ([]Stage, error) {
		return s.UseTemplate(ctx, b.Template)
	}))
	r.Delete("/stages/{id}", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.DeleteStage(r.Context(), chi.URLParam(r, "id"), r.URL.Query().Get("move_to"))
		reply(w, r, v, err)
	})
	r.Get("/roles", get(s.Roles))
	r.Put("/roles/{id}", with(func(ctx context.Context, id string, b roleReq) (any, error) { return nil, s.SetRole(ctx, id, b.Role) }))
	r.Put("/targets/{id}", with(func(ctx context.Context, id string, b targetReq) (any, error) {
		return nil, s.SetTarget(ctx, id, b.Month, b.Amount)
	}))
	r.Get("/explain/{id}", byID(s.Explain))
	r.Get("/log", get(s.Log))
}
