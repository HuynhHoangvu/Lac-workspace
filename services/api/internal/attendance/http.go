package attendance

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

type zoneReq struct {
	Name    string  `json:"name" validate:"required,max=120"`
	Lat     float64 `json:"lat" validate:"gte=-90,lte=90"`
	Lng     float64 `json:"lng" validate:"gte=-180,lte=180"`
	RadiusM int     `json:"radius_m" validate:"gte=20,lte=5000"`
	Active  *bool   `json:"active"`
}

func (z zoneReq) zone(id string) Zone {
	active := true
	if z.Active != nil {
		active = *z.Active
	}
	return Zone{ID: id, Name: z.Name, Lat: z.Lat, Lng: z.Lng, RadiusM: z.RadiusM, Active: active}
}

type clockReq struct {
	Kind        string  `json:"kind" validate:"required,oneof=in out"`
	Lat         float64 `json:"lat" validate:"gte=-90,lte=90"`
	Lng         float64 `json:"lng" validate:"gte=-180,lte=180"`
	AccuracyM   float64 `json:"accuracy_m" validate:"gt=0"`
	PhotoFileID string  `json:"photo_file_id" validate:"max=64"`
	Reason      string  `json:"reason" validate:"max=500"`
}

type reviewReq struct {
	Decision string `json:"decision" validate:"required,oneof=approve reject"`
	Note     string `json:"note" validate:"max=500"`
}

type zoneDTO struct {
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	Lat     float64 `json:"lat"`
	Lng     float64 `json:"lng"`
	RadiusM int     `json:"radius_m"`
	Active  bool    `json:"active"`
}

type recordDTO struct {
	ID          string    `json:"id"`
	UserID      string    `json:"user_id"`
	UserName    string    `json:"user_name"`
	Kind        string    `json:"kind"`
	At          time.Time `json:"at"`
	Lat         float64   `json:"lat"`
	Lng         float64   `json:"lng"`
	AccuracyM   float64   `json:"accuracy_m"`
	ZoneID      *string   `json:"zone_id"`
	ZoneName    string    `json:"zone_name"`
	DistanceM   *float64  `json:"distance_m"`
	InsideZone  bool      `json:"inside_zone"`
	PhotoFileID *string   `json:"photo_file_id"`
	Reason      string    `json:"reason"`
	Status      string    `json:"status"`
	ReviewNote  string    `json:"review_note"`
}

func toZoneDTO(z Zone) zoneDTO {
	return zoneDTO{ID: z.ID, Name: z.Name, Lat: z.Lat, Lng: z.Lng, RadiusM: z.RadiusM, Active: z.Active}
}

func toZoneDTOs(zs []Zone) []zoneDTO {
	out := make([]zoneDTO, 0, len(zs))
	for _, z := range zs {
		out = append(out, toZoneDTO(z))
	}
	return out
}

func toRecordDTO(r Record) recordDTO {
	return recordDTO{
		ID: r.ID, UserID: r.UserID, UserName: r.UserName, Kind: r.Kind, At: r.At, Lat: r.Lat, Lng: r.Lng,
		AccuracyM: r.AccuracyM, ZoneID: r.ZoneID, ZoneName: r.ZoneName, DistanceM: r.DistanceM,
		InsideZone: r.InsideZone, PhotoFileID: r.PhotoFileID, Reason: r.Reason, Status: r.Status, ReviewNote: r.ReviewNote,
	}
}

func toRecordDTOs(rs []Record) []recordDTO {
	out := make([]recordDTO, 0, len(rs))
	for _, r := range rs {
		out = append(out, toRecordDTO(r))
	}
	return out
}

func (h *handler) routes(r chi.Router) {
	r.Get("/today", h.today)
	r.Post("/clock", h.clock)
	r.Get("/records", h.records)
	r.Get("/report", h.report)
	r.Get("/zones", h.zones)
	r.Post("/zones", h.createZone)
	r.Patch("/zones/{id}", h.updateZone)
	r.Delete("/zones/{id}", h.deleteZone)
	r.Get("/pending", h.pending)
	r.Post("/records/{id}/review", h.review)
	r.Get("/admin/summary", h.adminSummary)
}

func (h *handler) today(w http.ResponseWriter, r *http.Request) {
	v, err := h.svc.Today(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{"records": toRecordDTOs(v.Records), "zones": toZoneDTOs(v.Zones)})
}

func (h *handler) clock(w http.ResponseWriter, r *http.Request) {
	var in clockReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	rec, err := h.svc.Clock(r.Context(), ClockInput(in))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toRecordDTO(rec))
}

func monthParam(r *http.Request) string {
	if m := r.URL.Query().Get("month"); m != "" {
		return m
	}
	return time.Now().Format("2006-01")
}

func (h *handler) records(w http.ResponseWriter, r *http.Request) {
	var recs []Record
	var err error
	if uid := r.URL.Query().Get("user_id"); uid != "" {
		recs, err = h.svc.RecordsForUser(r.Context(), uid, monthParam(r))
	} else {
		recs, err = h.svc.Records(r.Context(), monthParam(r))
	}
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toRecordDTOs(recs))
}

func (h *handler) adminSummary(w http.ResponseWriter, r *http.Request) {
	sums, err := h.svc.AdminSummary(r.Context(), monthParam(r))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, sums)
}

func (h *handler) report(w http.ResponseWriter, r *http.Request) {
	rp, err := h.svc.Report(r.Context(), monthParam(r))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{
		"month": rp.Month, "days_worked": rp.DaysWorked, "outside_zone": rp.OutsideZone,
		"pending": rp.Pending, "rejected": rp.Rejected, "missing_clock_out": rp.MissingClock,
	})
}

func (h *handler) zones(w http.ResponseWriter, r *http.Request) {
	zs, err := h.svc.Zones(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toZoneDTOs(zs))
}

func (h *handler) createZone(w http.ResponseWriter, r *http.Request) {
	var in zoneReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	z, err := h.svc.CreateZone(r.Context(), in.zone(""))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toZoneDTO(z))
}

func (h *handler) updateZone(w http.ResponseWriter, r *http.Request) {
	var in zoneReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	z, err := h.svc.UpdateZone(r.Context(), in.zone(chi.URLParam(r, "id")))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toZoneDTO(z))
}

func (h *handler) deleteZone(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteZone(r.Context(), chi.URLParam(r, "id")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) pending(w http.ResponseWriter, r *http.Request) {
	recs, err := h.svc.Pending(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toRecordDTOs(recs))
}

func (h *handler) review(w http.ResponseWriter, r *http.Request) {
	var in reviewReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	rec, err := h.svc.Review(r.Context(), chi.URLParam(r, "id"), in.Decision, in.Note)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toRecordDTO(rec))
}
