package archives

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func (h *handler) list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	out, err := h.svc.List(r.Context(), q.Get("category"), q.Get("security_level"), q.Get("q"))
	reply(w, r, out, err)
}

func (h *handler) get(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Get(r.Context(), chi.URLParam(r, "id"))
	reply(w, r, out, err)
}

func (h *handler) create(w http.ResponseWriter, r *http.Request) {
	var in CreateInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
		httpx.Fail(w, r, apperr.Validation)
		return
	}
	out, err := h.svc.Create(r.Context(), in)
	reply(w, r, out, err)
}

func (h *handler) sign(w http.ResponseWriter, r *http.Request) {
	out, err := h.svc.Sign(r.Context(), chi.URLParam(r, "id"))
	reply(w, r, out, err)
}

func (h *handler) remove(w http.ResponseWriter, r *http.Request) {
	reply(w, r, map[string]string{"status": "deleted"}, h.svc.Delete(r.Context(), chi.URLParam(r, "id")))
}

func reply(w http.ResponseWriter, r *http.Request, out any, err error) {
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, out)
}
