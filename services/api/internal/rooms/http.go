package rooms

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func (h *handler) routes(r chi.Router) {
	r.Get("/rooms", h.listRooms)
	r.Post("/rooms", h.createRoom)
	r.Get("/rooms/{id}", h.getRoom)
	r.Patch("/rooms/{id}", h.updateRoom)
	r.Delete("/rooms/{id}", h.deleteRoom)

	r.Get("/rooms/{id}/bookings", h.listBookings)
	r.Post("/rooms/{id}/bookings", h.bookRoom)
	r.Delete("/rooms/bookings/{bookingId}", h.cancelBooking)
}

func (h *handler) listRooms(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	building := r.URL.Query().Get("building")

	list, err := h.svc.Rooms(r.Context(), status, building)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, list)
}

func (h *handler) createRoom(w http.ResponseWriter, r *http.Request) {
	var in CreateRoomInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.CreateRoom(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) getRoom(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	res, err := h.svc.RoomByID(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) updateRoom(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in UpdateRoomInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.UpdateRoom(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) deleteRoom(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.svc.DeleteRoom(r.Context(), id); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"status": "deleted"})
}

func (h *handler) listBookings(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	list, err := h.svc.Bookings(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, list)
}

func (h *handler) bookRoom(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in BookRoomInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	res, err := h.svc.BookRoom(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, res)
}

func (h *handler) cancelBooking(w http.ResponseWriter, r *http.Request) {
	bookingID := chi.URLParam(r, "bookingId")
	if err := h.svc.CancelBooking(r.Context(), bookingID); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]string{"status": "cancelled"})
}
