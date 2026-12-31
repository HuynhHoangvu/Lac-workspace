// Package attendance is Lạc Attendance: geofenced clock in/out. A position is
// always required; inside a zone the clock is one tap, outside it a photo and a
// reason are mandatory and the record is queued for manager review.
package attendance

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"
	_ "time/tzdata" // runtime image may lack /usr/share/zoneinfo

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/pglock"
	"github.com/lark-platform/api/shared/reqctx"
)

// Files verifies that uploaded photos exist and are ready (files.Service).
type Files interface {
	AllReady(ctx context.Context, fileIDs []string) (bool, error)
}

// Notifier writes idempotent inbox notifications (adapter in app.go).
type Notifier interface {
	Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error
}

type Service struct {
	pool   *pgxpool.Pool
	store  *store
	files  Files
	notify Notifier
	live   func(ctx context.Context, tenantID string, userIDs []string, topic string)
	loc    *time.Location
	webURL string
}

const (
	maxAccuracyM = 150.0
	maxZones     = 50
)

func (s *Service) isAdmin(ctx context.Context) bool {
	t, _ := reqctx.TenantFrom(ctx)
	return t.Role == "OWNER" || t.Role == "ADMIN"
}

// scope says whose attendance the caller may review: everyone (admin, HR), the people of the
// departments they lead, or nobody (nil, false).
func (s *Service) scope(ctx context.Context) (all bool, people []string, err error) {
	if s.isAdmin(ctx) {
		return true, nil, nil
	}
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	if hr, err := orgtree.IsHR(ctx, s.pool, tid, uid); err != nil || hr {
		return hr, nil, err
	}
	people, err = orgtree.ManagedUsers(ctx, s.pool, tid, uid)
	return false, people, err
}

// mayReview: the record is someone else's and the caller oversees them.
func (s *Service) mayReview(ctx context.Context, userID string) bool {
	if userID == reqctx.UserID(ctx) {
		return false
	}
	all, people, err := s.scope(ctx)
	return err == nil && (all || slices.Contains(people, userID))
}

func keep[T any](list []T, people []string, user func(T) string) []T {
	out := list[:0]
	for _, v := range list {
		if slices.Contains(people, user(v)) {
			out = append(out, v)
		}
	}
	return out
}

func (s *Service) dayBounds(t time.Time) (time.Time, time.Time) {
	l := t.In(s.loc)
	start := time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, s.loc)
	return start, start.AddDate(0, 0, 1)
}

func wrap(err error) error {
	if err == nil {
		return nil
	}
	var ae *apperr.Error
	if errors.As(err, &ae) {
		return err
	}
	return apperr.Internal.WithCause(err)
}

// ── zones ──────────────────────────────────────────────────────────────────

func (s *Service) Zones(ctx context.Context) ([]Zone, error) {
	zs, err := s.store.zones(ctx, reqctx.TenantID(ctx))
	return zs, wrap(err)
}

func validZone(z *Zone) error {
	z.Name = strings.TrimSpace(z.Name)
	if z.Name == "" {
		return apperr.Validation.WithFields(map[string]any{"name": "required"})
	}
	return nil
}

func (s *Service) CreateZone(ctx context.Context, z Zone) (Zone, error) {
	if !s.isAdmin(ctx) {
		return Zone{}, apperr.Forbidden
	}
	if err := validZone(&z); err != nil {
		return Zone{}, err
	}
	existing, err := s.store.zones(ctx, reqctx.TenantID(ctx))
	if err != nil {
		return Zone{}, wrap(err)
	}
	if len(existing) >= maxZones {
		return Zone{}, apperr.Validation.WithFields(map[string]any{"zones": "at most 50"})
	}
	z.ID, z.TenantID = id.New(), reqctx.TenantID(ctx)
	return z, wrap(s.store.insertZone(ctx, z))
}

func (s *Service) UpdateZone(ctx context.Context, z Zone) (Zone, error) {
	if !s.isAdmin(ctx) {
		return Zone{}, apperr.Forbidden
	}
	if err := validZone(&z); err != nil {
		return Zone{}, err
	}
	z.TenantID = reqctx.TenantID(ctx)
	return z, wrap(s.store.updateZone(ctx, z))
}

func (s *Service) DeleteZone(ctx context.Context, zoneID string) error {
	if !s.isAdmin(ctx) {
		return apperr.Forbidden
	}
	return wrap(s.store.deleteZone(ctx, reqctx.TenantID(ctx), zoneID))
}

// ── clocking ───────────────────────────────────────────────────────────────

type ClockInput struct {
	Kind        string
	Lat, Lng    float64
	AccuracyM   float64
	PhotoFileID string
	Reason      string
	Auto        bool   // made by the app on open: clock-in only, inside a zone, in the morning window
	QR          string // token from the office screen; replaces the position check
}

func (s *Service) Clock(ctx context.Context, in ClockInput) (Record, error) {
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	now := time.Now()
	from, to := s.dayBounds(now)
	var qrSlot *int64
	if in.QR != "" {
		slot, err := s.checkQR(ctx, tid, in.QR, now)
		if err != nil {
			return Record{}, err
		}
		qrSlot = &slot
	} else if in.AccuracyM <= 0 || in.AccuracyM > maxAccuracyM {
		return Record{}, apperr.Validation.WithFields(map[string]any{"accuracy_m": "location too imprecise, move outdoors and retry"})
	}
	if in.Auto && (in.Kind != "in" || qrSlot != nil) {
		return Record{}, apperr.Validation.WithFields(map[string]any{"auto": "clock-in by position only"})
	}

	var rec Record
	// Records must alternate in/out. Reading the last record and inserting the next one is a
	// check-then-write, so it runs under a per-user lock: two simultaneous "in" taps cannot both pass.
	err := pglock.Tx(ctx, s.pool, "att:"+tid+":"+uid, func(tx pgx.Tx) error {
		st := s.store.with(tx)
		today, err := st.records(ctx, tid, uid, from, to)
		if err != nil {
			return wrap(err)
		}
		last := ""
		if n := len(today); n > 0 {
			last = today[n-1].Kind
		}
		if in.Kind == "in" && last == "in" {
			return apperr.Conflict.WithFields(map[string]any{"kind": "already clocked in"})
		}
		if in.Kind == "out" && last != "in" {
			return apperr.Conflict.WithFields(map[string]any{"kind": "not clocked in"})
		}
		if in.Auto {
			why, err := s.autoClosed(ctx, tx, tid, uid, now, len(today) > 0)
			if err != nil {
				return wrap(err)
			}
			if why != "" {
				return apperr.Conflict.WithFields(map[string]any{"auto": why})
			}
		}

		zones, err := st.zones(ctx, tid)
		if err != nil {
			return wrap(err)
		}
		z, dist, inside, found := nearest(zones, in.Lat, in.Lng)

		rec = Record{
			ID: id.New(), TenantID: tid, UserID: uid, Kind: in.Kind, At: now, Lat: in.Lat, Lng: in.Lng,
			AccuracyM: in.AccuracyM, InsideZone: inside, Status: "ok", Source: "tap",
		}
		if found && in.AccuracyM > 0 {
			rec.ZoneID, rec.DistanceM = &z.ID, &dist
		}
		switch {
		case qrSlot != nil: // the office screen proves presence
			rec.InsideZone, rec.Source, rec.QRSlot = true, "qr", qrSlot
		case in.Auto && !inside: // never queue a photo request the person did not ask for
			return apperr.Validation.WithFields(map[string]any{"auto": "outside every zone"})
		case in.Auto:
			rec.Source = "auto"
		case !inside:
			reason := strings.TrimSpace(in.Reason)
			if len([]rune(reason)) < 3 {
				return apperr.Validation.WithFields(map[string]any{"reason": "required outside a zone"})
			}
			if in.PhotoFileID == "" {
				return apperr.Validation.WithFields(map[string]any{"photo_file_id": "required outside a zone"})
			}
			if ok, err := s.files.AllReady(ctx, []string{in.PhotoFileID}); err != nil || !ok {
				return apperr.Validation.WithFields(map[string]any{"photo_file_id": "photo not uploaded"})
			}
			rec.Reason, rec.PhotoFileID, rec.Status = reason, &in.PhotoFileID, "pending"
		}
		if err := st.insertRecord(ctx, rec); err != nil {
			if pgCode(err) == "23505" {
				return apperr.Conflict.WithFields(map[string]any{"qr": "code already used, scan the new one"})
			}
			return wrap(err)
		}
		return nil
	})
	if err != nil {
		return Record{}, wrap(err)
	}
	mgrs, err := s.reviewers(ctx, tid, uid)
	if rec.Status == "pending" && s.notify != nil && err == nil {
		_ = s.notify.Notify(ctx, tid, mgrs, "att-pending:"+rec.ID, "attendance.pending",
			"Chấm công ngoài khu vực", rec.Reason, rec.ID, map[string]any{"record_id": rec.ID, "user_id": uid})
	}
	s.changed(ctx, tid, uid, mgrs)
	return s.store.byID(ctx, tid, rec.ID)
}

type TodayView struct {
	Records  []Record
	Zones    []Zone
	Shift    *Shift
	AutoOpen bool   // an automatic clock-in would be accepted now (zone permitting)
	Due      string // in or out when it is time to clock and they have not, else empty
}

func (s *Service) Today(ctx context.Context) (TodayView, error) {
	tid := reqctx.TenantID(ctx)
	from, to := s.dayBounds(time.Now())
	recs, err := s.store.records(ctx, tid, reqctx.UserID(ctx), from, to)
	if err != nil {
		return TodayView{}, wrap(err)
	}
	zs, err := s.store.zones(ctx, tid)
	if err != nil {
		return TodayView{}, wrap(err)
	}
	uid := reqctx.UserID(ctx)
	sh, err := shiftFor(ctx, s.pool, tid, uid)
	if err != nil {
		return TodayView{}, wrap(err)
	}
	why, err := s.autoClosed(ctx, s.pool, tid, uid, time.Now(), len(recs) > 0)
	if err != nil {
		return TodayView{}, wrap(err)
	}
	v := TodayView{Records: recs, Zones: zs, Shift: sh, AutoOpen: why == ""}
	due, err := s.store.dueClocks(ctx, tid, uid, time.Now().In(s.loc))
	if err != nil {
		return TodayView{}, wrap(err)
	}
	if len(due) > 0 {
		v.Due = due[0].Kind
	}
	return v, nil
}

func (s *Service) monthBounds(month string) (time.Time, time.Time, error) {
	t, err := time.ParseInLocation("2006-01", month, s.loc)
	if err != nil {
		return time.Time{}, time.Time{}, apperr.Validation.WithFields(map[string]any{"month": "YYYY-MM"})
	}
	return t, t.AddDate(0, 1, 0), nil
}

func (s *Service) Records(ctx context.Context, month string) ([]Record, error) {
	return s.RecordsForUser(ctx, reqctx.UserID(ctx), month)
}

func (s *Service) RecordsForUser(ctx context.Context, targetUserID, month string) ([]Record, error) {
	if targetUserID != reqctx.UserID(ctx) && !s.mayReview(ctx, targetUserID) {
		return nil, apperr.Forbidden
	}
	from, to, err := s.monthBounds(month)
	if err != nil {
		return nil, err
	}
	recs, err := s.store.records(ctx, reqctx.TenantID(ctx), targetUserID, from, to)
	return recs, wrap(err)
}

func (s *Service) AdminSummary(ctx context.Context, month string) ([]EmployeeSummary, error) {
	all, people, err := s.scope(ctx)
	if err != nil {
		return nil, wrap(err)
	}
	if !all && len(people) == 0 {
		return nil, apperr.Forbidden
	}
	from, to, err := s.monthBounds(month)
	if err != nil {
		return nil, err
	}
	res, err := s.store.employeeSummaries(ctx, reqctx.TenantID(ctx), from, to)
	if !all {
		res = keep(res, people, func(e EmployeeSummary) string { return e.UserID })
	}
	return res, wrap(err)
}

type Report struct {
	Month        string
	DaysWorked   int
	OutsideZone  int
	Pending      int
	Rejected     int
	MissingClock int // past days with a clock-in but no clock-out
	Late         int
	Early        int
	LeaveDays    int
	Holidays     int
	Absent       int // past workdays with no clock-in, holiday or approved leave
	Shift        *Shift
	Days         []Day
}

func (s *Service) Report(ctx context.Context, month string) (Report, error) {
	return s.ReportFor(ctx, reqctx.UserID(ctx), month)
}

// ── review (admin) ─────────────────────────────────────────────────────────

func (s *Service) Pending(ctx context.Context) ([]Record, error) {
	all, people, err := s.scope(ctx)
	if err != nil {
		return nil, wrap(err)
	}
	if !all && len(people) == 0 {
		return nil, apperr.Forbidden
	}
	recs, err := s.store.pending(ctx, reqctx.TenantID(ctx))
	if !all {
		people = slices.DeleteFunc(people, func(u string) bool { return u == reqctx.UserID(ctx) })
		recs = keep(recs, people, func(r Record) string { return r.UserID })
	}
	return recs, wrap(err)
}

func (s *Service) Review(ctx context.Context, recordID, decision, note string) (Record, error) {
	status := map[string]string{"approve": "approved", "reject": "rejected"}[decision]
	if status == "" {
		return Record{}, apperr.Validation.WithFields(map[string]any{"decision": "approve|reject"})
	}
	tid := reqctx.TenantID(ctx)
	rec, err := s.store.byID(ctx, tid, recordID)
	if err != nil {
		return Record{}, wrap(err)
	}
	if !s.mayReview(ctx, rec.UserID) {
		return Record{}, apperr.Forbidden
	}
	if err := s.store.review(ctx, tid, recordID, reqctx.UserID(ctx), status, strings.TrimSpace(note)); err != nil {
		return Record{}, wrap(err)
	}
	if s.notify != nil {
		title := "Chấm công đã được duyệt"
		if status == "rejected" {
			title = "Chấm công bị từ chối"
		}
		_ = s.notify.Notify(ctx, tid, []string{rec.UserID}, "att-review:"+recordID, "attendance."+status, title, note, recordID, nil)
	}
	mgrs, _ := s.reviewers(ctx, tid, rec.UserID)
	s.changed(ctx, tid, rec.UserID, mgrs)
	return s.store.byID(ctx, tid, recordID)
}

// ── reminders ──────────────────────────────────────────────────────────────

// RunReminders nudges people who should have clocked in or out by now, once a day each.
func (s *Service) RunReminders(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.Remind(ctx, time.Now())
		}
	}
}

// Remind sends the reminders due at now; the key keeps each to one per person and day.
func (s *Service) Remind(ctx context.Context, now time.Time) {
	if s.notify == nil {
		return
	}
	due, err := s.store.dueClocks(ctx, "", "", now.In(s.loc))
	if err != nil {
		slog.Warn("attendance reminders", "err", err)
		return
	}
	date := now.In(s.loc).Format("2006-01-02")
	for _, d := range due {
		title, body := "Bạn chưa ra ca", "Hết giờ làm rồi. Bấm để ra ca."
		if d.Kind == "in" {
			title = "Đến giờ vào ca"
			body = fmt.Sprintf("Ca %s bắt đầu lúc %02d:%02d. Bấm để vào ca.", d.Shift, d.StartMin/60, d.StartMin%60)
		}
		link := "/attendance"
		if d.Chat {
			link = "/messenger?conversation=lac"
		}
		key := fmt.Sprintf("att-%s:%s:%s", d.Kind, d.UserID, date)
		_ = s.notify.Notify(ctx, d.TenantID, []string{d.UserID}, key, "attendance.reminder", title, body, "", map[string]any{"link": link})
	}
}

// reviewers are who checks this person's attendance: their heads and HR, or the admins when
// there are none.
func (s *Service) reviewers(ctx context.Context, tid, userID string) ([]string, error) {
	mgrs, err := orgtree.ManagersOf(ctx, s.pool, tid, userID)
	if hr, e := orgtree.HRUsers(ctx, s.pool, tid); e == nil {
		mgrs = append(mgrs, hr...)
	}
	if err != nil || len(mgrs) == 0 {
		mgrs, err = s.store.managers(ctx, tid)
	}
	return mgrs, err
}

// changed refreshes the open attendance screens of the person and of those who review them.
func (s *Service) changed(ctx context.Context, tid, userID string, reviewers []string) {
	if s.live != nil {
		s.live(ctx, tid, append([]string{userID}, reviewers...), "attendance")
	}
}
