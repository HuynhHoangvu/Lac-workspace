package okr

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func (h *handler) routes(r chi.Router) {
	r.Get("/cycles", h.listCycles)
	r.Post("/cycles", h.createCycle)
	r.Get("/stats", h.stats)
	r.Get("/tree", h.tree)

	r.Get("/objectives", h.listObjectives)
	r.Post("/objectives", h.createObjective)
	r.Get("/objectives/{id}", h.getObjective)
	r.Patch("/objectives/{id}", h.updateObjective)
	r.Delete("/objectives/{id}", h.deleteObjective)

	r.Post("/key-results", h.createKeyResult)
	r.Patch("/key-results/{id}", h.updateKeyResult)
	r.Delete("/key-results/{id}", h.deleteKeyResult)
	r.Get("/key-results/{id}/checkins", h.listCheckins)
	r.Post("/key-results/{id}/checkins", h.createCheckin)
}

func (h *handler) listCycles(w http.ResponseWriter, r *http.Request) {
	cycles, err := h.svc.Cycles(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, cycles)
}

func (h *handler) createCycle(w http.ResponseWriter, r *http.Request) {
	var in CreateCycleInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	c, err := h.svc.CreateCycle(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, c)
}

func (h *handler) stats(w http.ResponseWriter, r *http.Request) {
	cycleID := r.URL.Query().Get("cycle_id")
	st, err := h.svc.Stats(r.Context(), cycleID)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, st)
}

func (h *handler) tree(w http.ResponseWriter, r *http.Request) {
	cycleID := r.URL.Query().Get("cycle_id")
	tr, err := h.svc.AlignmentTree(r.Context(), cycleID)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, tr)
}

func (h *handler) listObjectives(w http.ResponseWriter, r *http.Request) {
	cycleID := r.URL.Query().Get("cycle_id")
	level := r.URL.Query().Get("level")
	ownerID := r.URL.Query().Get("owner_id")
	q := r.URL.Query().Get("q")

	objs, err := h.svc.Objectives(r.Context(), cycleID, level, ownerID, q)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, objs)
}

func (h *handler) createObjective(w http.ResponseWriter, r *http.Request) {
	var in CreateObjectiveInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	o, err := h.svc.CreateObjective(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, o)
}

func (h *handler) getObjective(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	o, err := h.svc.ObjectiveByID(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, o)
}

func (h *handler) updateObjective(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in UpdateObjectiveInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	o, err := h.svc.UpdateObjective(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, o)
}

func (h *handler) deleteObjective(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.svc.DeleteObjective(r.Context(), id); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) createKeyResult(w http.ResponseWriter, r *http.Request) {
	var in CreateKeyResultInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	kr, err := h.svc.CreateKeyResult(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, kr)
}

func (h *handler) updateKeyResult(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in UpdateKeyResultInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	kr, err := h.svc.UpdateKeyResult(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, kr)
}

func (h *handler) deleteKeyResult(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.svc.DeleteKeyResult(r.Context(), id); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listCheckins(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	chks, err := h.svc.Checkins(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, chks)
}

func (h *handler) createCheckin(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in CreateCheckinInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	chk, err := h.svc.CreateCheckin(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, chk)
}
