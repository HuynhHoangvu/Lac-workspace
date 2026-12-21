package slides

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func (h *handler) routes(r chi.Router) {
	r.Get("/decks", h.listDecks)
	r.Post("/decks", h.createDeck)
	r.Get("/decks/{id}", h.getDeck)
	r.Patch("/decks/{id}", h.updateDeck)
	r.Delete("/decks/{id}", h.deleteDeck)

	r.Post("/decks/{id}/slides", h.createSlide)
	r.Post("/decks/{id}/reorder", h.reorderSlides)

	r.Patch("/slides/{slideId}", h.updateSlide)
	r.Delete("/slides/{slideId}", h.deleteSlide)
	r.Post("/slides/{slideId}/duplicate", h.duplicateSlide)
	r.Post("/slides/{slideId}/editing", h.claimEditing)
	r.Delete("/slides/{slideId}/editing", h.releaseEditing)
}

func (h *handler) claimEditing(w http.ResponseWriter, r *http.Request) {
	e, err := h.svc.ClaimEditing(r.Context(), chi.URLParam(r, "slideId"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, e)
}

func (h *handler) releaseEditing(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.ReleaseEditing(r.Context(), chi.URLParam(r, "slideId")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listDecks(w http.ResponseWriter, r *http.Request) {
	search := r.URL.Query().Get("q")
	decks, err := h.svc.Decks(r.Context(), search)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, decks)
}

func (h *handler) createDeck(w http.ResponseWriter, r *http.Request) {
	var in CreateDeckInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	deck, err := h.svc.CreateDeck(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, deck)
}

func (h *handler) getDeck(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	deck, err := h.svc.DeckByID(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, deck)
}

func (h *handler) updateDeck(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in UpdateDeckInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	deck, err := h.svc.UpdateDeck(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, deck)
}

func (h *handler) deleteDeck(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.svc.DeleteDeck(r.Context(), id); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) createSlide(w http.ResponseWriter, r *http.Request) {
	deckID := chi.URLParam(r, "id")
	var in CreateSlideInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	slide, err := h.svc.CreateSlide(r.Context(), deckID, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, slide)
}

func (h *handler) reorderSlides(w http.ResponseWriter, r *http.Request) {
	deckID := chi.URLParam(r, "id")
	var in ReorderSlidesInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.ReorderSlides(r.Context(), deckID, in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) updateSlide(w http.ResponseWriter, r *http.Request) {
	slideID := chi.URLParam(r, "slideId")
	var in UpdateSlideInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	slide, err := h.svc.UpdateSlide(r.Context(), slideID, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, slide)
}

func (h *handler) deleteSlide(w http.ResponseWriter, r *http.Request) {
	slideID := chi.URLParam(r, "slideId")
	if err := h.svc.DeleteSlide(r.Context(), slideID); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) duplicateSlide(w http.ResponseWriter, r *http.Request) {
	slideID := chi.URLParam(r, "slideId")
	slide, err := h.svc.DuplicateSlide(r.Context(), slideID)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, slide)
}
