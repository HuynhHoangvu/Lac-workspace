package attendance

// Shifts, public holidays, approved leave, the monthly sheet, the office QR code and the
// auto clock-in on app open.

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/pglock"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/secret"
)

const (
	qrPeriod    = 30 // seconds a QR code is shown; it is accepted for two periods
	undoWithin  = 10 * time.Minute
	autoBefore  = 90 * time.Minute // auto clock-in opens this long before the shift starts
	autoAfter   = 120 * time.Minute
	defaultFrom = 8 * 60 // shift start used for the auto window when no shift is set
)

type Shift struct {
	ID       string  `json:"id"`
	DeptID   *string `json:"dept_id"`
	DeptName string  `json:"dept_name"`
	Name     string  `json:"name"`
	StartMin int     `json:"start_min"`
	EndMin   int     `json:"end_min"`
	GraceMin int     `json:"grace_min"`
	Weekdays []int32 `json:"weekdays"` // 0 = Sunday
}

type Holiday struct {
	Day  string `json:"day"` // YYYY-MM-DD
	Name string `json:"name"`
}

// canManage: shifts, holidays and the office QR belong to admins and HR.
func (s *Service) canManage(ctx context.Context) bool {
	if s.isAdmin(ctx) {
		return true
	}
	hr, err := orgtree.IsHR(ctx, s.pool, reqctx.TenantID(ctx), reqctx.UserID(ctx))
	return err == nil && hr
}

func pgCode(err error) string {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		return pg.Code
	}
	return ""
}

// ── shifts ─────────────────────────────────────────────────────────────────

func (s *Service) Shifts(ctx context.Context) ([]Shift, error) {
	rows, err := s.pool.Query(ctx, `SELECT s.id, s.dept_id, COALESCE(d.name, ''), s.name, s.start_min, s.end_min, s.grace_min, s.weekdays
		FROM attendance_shifts s LEFT JOIN departments d ON d.id = s.dept_id
		WHERE s.tenant_id=$1 ORDER BY s.dept_id NULLS FIRST, s.name`, reqctx.TenantID(ctx))
	if err != nil {
		return nil, wrap(err)
	}
	out, err := pgx.CollectRows(rows, scanShift)
	return out, wrap(err)
}

func scanShift(row pgx.CollectableRow) (Shift, error) {
	var sh Shift
	err := row.Scan(&sh.ID, &sh.DeptID, &sh.DeptName, &sh.Name, &sh.StartMin, &sh.EndMin, &sh.GraceMin, &sh.Weekdays)
	return sh, err
}

func validShift(sh *Shift) error {
	sh.Name = strings.TrimSpace(sh.Name)
	f := map[string]any{}
	if sh.Name == "" {
		f["name"] = "required"
	}
	if sh.StartMin < 0 || sh.EndMin > 1440 || sh.EndMin <= sh.StartMin {
		f["end_min"] = "must be after start_min, same day"
	}
	if sh.GraceMin < 0 || sh.GraceMin > 240 {
		f["grace_min"] = "0-240"
	}
	slices.Sort(sh.Weekdays)
	sh.Weekdays = slices.Compact(sh.Weekdays)
	if len(sh.Weekdays) == 0 || sh.Weekdays[0] < 0 || sh.Weekdays[len(sh.Weekdays)-1] > 6 {
		f["weekdays"] = "0-6, at least one"
	}
	if sh.DeptID != nil && *sh.DeptID == "" {
		sh.DeptID = nil
	}
	if len(f) > 0 {
		return apperr.Validation.WithFields(f)
	}
	return nil
}

func shiftErr(err error) error {
	switch pgCode(err) {
	case "23505":
		return apperr.Conflict.WithFields(map[string]any{"dept_id": "this department already has a shift"})
	case "23503":
		return apperr.Validation.WithFields(map[string]any{"dept_id": "unknown department"})
	}
	return wrap(err)
}

func (s *Service) SaveShift(ctx context.Context, sh Shift) (Shift, error) {
	if !s.canManage(ctx) {
		return Shift{}, apperr.Forbidden
	}
	if err := validShift(&sh); err != nil {
		return Shift{}, err
	}
	tid := reqctx.TenantID(ctx)
	if sh.ID == "" {
		sh.ID = id.New()
		_, err := s.pool.Exec(ctx, `INSERT INTO attendance_shifts (id, tenant_id, dept_id, name, start_min, end_min, grace_min, weekdays)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, sh.ID, tid, sh.DeptID, sh.Name, sh.StartMin, sh.EndMin, sh.GraceMin, sh.Weekdays)
		if err != nil {
			return Shift{}, shiftErr(err)
		}
	} else {
		tag, err := s.pool.Exec(ctx, `UPDATE attendance_shifts SET dept_id=$3, name=$4, start_min=$5, end_min=$6, grace_min=$7, weekdays=$8
			WHERE id=$1 AND tenant_id=$2`, sh.ID, tid, sh.DeptID, sh.Name, sh.StartMin, sh.EndMin, sh.GraceMin, sh.Weekdays)
		if err != nil {
			return Shift{}, shiftErr(err)
		}
		if tag.RowsAffected() == 0 {
			return Shift{}, apperr.NotFound
		}
	}
	s.changed(ctx, tid, reqctx.UserID(ctx), nil)
	return sh, nil
}

func (s *Service) DeleteShift(ctx context.Context, shiftID string) error {
	if !s.canManage(ctx) {
		return apperr.Forbidden
	}
	tag, err := s.pool.Exec(ctx, `DELETE FROM attendance_shifts WHERE id=$1 AND tenant_id=$2`, shiftID, reqctx.TenantID(ctx))
	if err == nil && tag.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return wrap(err)
}

// shiftFor is the shift of one of the person's departments, else the company default, else nil.
func shiftFor(ctx context.Context, q dbtx, tid, uid string) (*Shift, error) {
	rows, err := q.Query(ctx, `SELECT s.id, s.dept_id, '', s.name, s.start_min, s.end_min, s.grace_min, s.weekdays
		FROM attendance_shifts s
		WHERE s.tenant_id=$1 AND (s.dept_id IS NULL OR s.dept_id IN
			(SELECT department_id FROM department_members WHERE tenant_id=$1 AND user_id=$2))
		ORDER BY s.dept_id NULLS LAST, s.name LIMIT 1`, tid, uid)
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, scanShift)
	if err != nil || len(list) == 0 {
		return nil, err
	}
	return &list[0], nil
}

func workday(sh *Shift, d time.Time) bool {
	if sh == nil {
		return d.Weekday() != time.Saturday && d.Weekday() != time.Sunday
	}
	return slices.Contains(sh.Weekdays, int32(d.Weekday()))
}

// ── holidays ───────────────────────────────────────────────────────────────

func (s *Service) Holidays(ctx context.Context, year int) ([]Holiday, error) {
	from := fmt.Sprintf("%04d-01-01", year)
	to := fmt.Sprintf("%04d-01-01", year+1)
	return holidaysIn(ctx, s.pool, reqctx.TenantID(ctx), from, to)
}

func holidaysIn(ctx context.Context, q dbtx, tid, from, to string) ([]Holiday, error) {
	rows, err := q.Query(ctx, `SELECT to_char(day, 'YYYY-MM-DD'), name FROM attendance_holidays
		WHERE tenant_id=$1 AND day >= $2::date AND day < $3::date ORDER BY day`, tid, from, to)
	if err != nil {
		return nil, wrap(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Holiday])
	return out, wrap(err)
}

func (s *Service) SaveHoliday(ctx context.Context, h Holiday) (Holiday, error) {
	if !s.canManage(ctx) {
		return Holiday{}, apperr.Forbidden
	}
	h.Name = strings.TrimSpace(h.Name)
	if _, err := time.Parse("2006-01-02", h.Day); err != nil || h.Name == "" {
		return Holiday{}, apperr.Validation.WithFields(map[string]any{"day": "YYYY-MM-DD", "name": "required"})
	}
	tid := reqctx.TenantID(ctx)
	_, err := s.pool.Exec(ctx, `INSERT INTO attendance_holidays (tenant_id, day, name) VALUES ($1,$2::date,$3)
		ON CONFLICT (tenant_id, day) DO UPDATE SET name = EXCLUDED.name`, tid, h.Day, h.Name)
	if err != nil {
		return Holiday{}, wrap(err)
	}
	s.changed(ctx, tid, reqctx.UserID(ctx), nil)
	return h, nil
}

func (s *Service) DeleteHoliday(ctx context.Context, day string) error {
	if !s.canManage(ctx) {
		return apperr.Forbidden
	}
	if _, err := time.Parse("2006-01-02", day); err != nil {
		return apperr.Validation.WithFields(map[string]any{"day": "YYYY-MM-DD"})
	}
	tag, err := s.pool.Exec(ctx, `DELETE FROM attendance_holidays WHERE tenant_id=$1 AND day=$2::date`, reqctx.TenantID(ctx), day)
	if err == nil && tag.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return wrap(err)
}

// ── leave ──────────────────────────────────────────────────────────────────

type dateRange struct{ From, To string } // inclusive YYYY-MM-DD

// leaveIn: the person's approved leave requests touching [from, to).
func leaveIn(ctx context.Context, q dbtx, tid, uid, from, to string) ([]dateRange, error) {
	rows, err := q.Query(ctx, `SELECT COALESCE(r.form_data->>'start_date', ''), COALESCE(r.form_data->>'end_date', '')
		FROM approval_requests r JOIN approval_definitions d ON d.id = r.definition_id
		WHERE r.tenant_id=$1 AND r.applicant_id=$2 AND r.status='approved' AND d.kind='leave'
		  AND r.form_data->>'start_date' < $4 AND r.form_data->>'end_date' >= $3`, tid, uid, from, to)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[dateRange])
}

func onLeave(leave []dateRange, day string) bool {
	return slices.ContainsFunc(leave, func(r dateRange) bool { return r.From <= day && day <= r.To })
}

// ── the monthly sheet ──────────────────────────────────────────────────────

// Day is one line of the sheet. Status: work, holiday, off (not a workday), leave, absent, upcoming.
type Day struct {
	Date     string     `json:"date"`
	Status   string     `json:"status"`
	In       *time.Time `json:"in"`
	Out      *time.Time `json:"out"`
	LateMin  int        `json:"late_min"`
	EarlyMin int        `json:"early_min"`
	Note     string     `json:"note"`
}

func (s *Service) ReportFor(ctx context.Context, userID, month string) (Report, error) {
	recs, err := s.RecordsForUser(ctx, userID, month)
	if err != nil {
		return Report{}, err
	}
	from, to, _ := s.monthBounds(month)
	tid := reqctx.TenantID(ctx)
	fromS, toS := from.Format("2006-01-02"), to.Format("2006-01-02")
	shift, err := shiftFor(ctx, s.pool, tid, userID)
	if err != nil {
		return Report{}, wrap(err)
	}
	hols, err := holidaysIn(ctx, s.pool, tid, fromS, toS)
	if err != nil {
		return Report{}, err
	}
	leave, err := leaveIn(ctx, s.pool, tid, userID, fromS, toS)
	if err != nil {
		return Report{}, wrap(err)
	}
	return buildSheet(month, from, to, s.dayStart(time.Now()), shift, hols, leave, recs), nil
}

func (s *Service) dayStart(t time.Time) time.Time { d, _ := s.dayBounds(t); return d }

// buildSheet turns records into days. Rejected records do not count as work.
func buildSheet(month string, from, to, today time.Time, sh *Shift, hols []Holiday, leave []dateRange, recs []Record) Report {
	rp := Report{Month: month, Shift: sh, Days: []Day{}}
	holiday := map[string]string{}
	for _, h := range hols {
		holiday[h.Day] = h.Name
	}
	byDay := map[string][]Record{}
	for _, r := range recs {
		if !r.InsideZone {
			rp.OutsideZone++
		}
		switch r.Status {
		case "pending":
			rp.Pending++
		case "rejected":
			rp.Rejected++
			continue
		}
		k := r.At.In(from.Location()).Format("2006-01-02")
		byDay[k] = append(byDay[k], r)
	}
	for d := from; d.Before(to); d = d.AddDate(0, 0, 1) {
		key := d.Format("2006-01-02")
		day := Day{Date: key, Note: holiday[key]}
		for _, r := range byDay[key] {
			at := r.At
			if r.Kind == "in" && day.In == nil {
				day.In = &at
			}
			if r.Kind == "out" {
				day.Out = &at
			}
		}
		_, isHoliday := holiday[key]
		switch {
		case day.In != nil:
			day.Status = "work"
			rp.DaysWorked++
			if day.Out == nil && d.Before(today) {
				rp.MissingClock++
			}
			if sh != nil {
				start := d.Add(time.Duration(sh.StartMin) * time.Minute)
				if late := day.In.Sub(start); late > time.Duration(sh.GraceMin)*time.Minute {
					day.LateMin = int((late + time.Minute - 1) / time.Minute)
					rp.Late++
				}
				end := d.Add(time.Duration(sh.EndMin) * time.Minute)
				if day.Out != nil && day.Out.Before(end) {
					day.EarlyMin = int((end.Sub(*day.Out) + time.Minute - 1) / time.Minute)
					rp.Early++
				}
			}
		case isHoliday:
			day.Status = "holiday"
			rp.Holidays++
		case !workday(sh, d):
			day.Status = "off"
		case onLeave(leave, key):
			day.Status = "leave"
			rp.LeaveDays++
		case !d.Before(today):
			day.Status = "upcoming"
		default:
			day.Status = "absent"
			rp.Absent++
		}
		rp.Days = append(rp.Days, day)
	}
	return rp
}

// ── auto clock-in on app open ──────────────────────────────────────────────

// autoClosed says why an automatic clock-in is not allowed now ("" = allowed): only on a
// workday that is not a holiday or leave, near the start of the shift, before any clock today.
func (s *Service) autoClosed(ctx context.Context, q dbtx, tid, uid string, now time.Time, clockedToday bool) (string, error) {
	if clockedToday {
		return "already clocked today", nil
	}
	day := s.dayStart(now)
	key := day.Format("2006-01-02")
	sh, err := shiftFor(ctx, q, tid, uid)
	if err != nil {
		return "", err
	}
	if !workday(sh, day) {
		return "not a workday", nil
	}
	hols, err := holidaysIn(ctx, q, tid, key, day.AddDate(0, 0, 1).Format("2006-01-02"))
	if err != nil {
		return "", err
	}
	if len(hols) > 0 {
		return "holiday", nil
	}
	leave, err := leaveIn(ctx, q, tid, uid, key, day.AddDate(0, 0, 1).Format("2006-01-02"))
	if err != nil {
		return "", err
	}
	if len(leave) > 0 {
		return "on leave", nil
	}
	start := defaultFrom
	if sh != nil {
		start = sh.StartMin
	}
	at := day.Add(time.Duration(start) * time.Minute)
	if now.Before(at.Add(-autoBefore)) || now.After(at.Add(autoAfter)) {
		return "outside the morning window", nil
	}
	return "", nil
}

// Undo removes an automatic clock-in the person just made, if nothing came after it.
func (s *Service) Undo(ctx context.Context, recordID string) error {
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	from, to := s.dayBounds(time.Now())
	err := pglock.Tx(ctx, s.pool, "att:"+tid+":"+uid, func(tx pgx.Tx) error {
		today, err := s.store.with(tx).records(ctx, tid, uid, from, to)
		if err != nil {
			return err
		}
		n := len(today)
		if n == 0 || today[n-1].ID != recordID {
			return apperr.NotFound
		}
		if r := today[n-1]; r.Source != "auto" || time.Since(r.At) > undoWithin {
			return apperr.Conflict.WithFields(map[string]any{"id": "only a recent automatic clock-in can be undone"})
		}
		_, err = tx.Exec(ctx, `DELETE FROM attendance_records WHERE id=$1 AND tenant_id=$2 AND user_id=$3`, recordID, tid, uid)
		return err
	})
	if err != nil {
		return wrap(err)
	}
	mgrs, _ := s.reviewers(ctx, tid, uid)
	s.changed(ctx, tid, uid, mgrs)
	return nil
}

// ── office QR code ─────────────────────────────────────────────────────────

func (s *Service) qrKey(ctx context.Context, tid string) ([]byte, error) {
	if _, err := s.pool.Exec(ctx, `INSERT INTO attendance_qr_keys (tenant_id, secret) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
		tid, secret.NewToken()); err != nil {
		return nil, err
	}
	var k string
	err := s.pool.QueryRow(ctx, `SELECT secret FROM attendance_qr_keys WHERE tenant_id=$1`, tid).Scan(&k)
	return []byte(k), err
}

func qrSign(key []byte, tid string, slot int64) string {
	m := hmac.New(sha256.New, key)
	_, _ = fmt.Fprintf(m, "%s|%d", tid, slot) // a hash never fails to write
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil)[:16])
}

type QRCode struct {
	Token     string
	ExpiresAt time.Time // accepted until then
	RefreshAt time.Time // show the next code from then
}

// QR is the code shown on the office screen; it changes every 30 seconds.
func (s *Service) QR(ctx context.Context) (QRCode, error) {
	if !s.canManage(ctx) {
		return QRCode{}, apperr.Forbidden
	}
	tid := reqctx.TenantID(ctx)
	key, err := s.qrKey(ctx, tid)
	if err != nil {
		return QRCode{}, wrap(err)
	}
	slot := time.Now().Unix() / qrPeriod
	return QRCode{
		Token:     fmt.Sprintf("%d.%s", slot, qrSign(key, tid, slot)),
		RefreshAt: time.Unix((slot+1)*qrPeriod, 0),
		ExpiresAt: time.Unix((slot+2)*qrPeriod, 0),
	}, nil
}

// checkQR returns the code's time slot when it was signed for this company within the last minute.
func (s *Service) checkQR(ctx context.Context, tid, token string, now time.Time) (int64, error) {
	bad := apperr.Validation.WithFields(map[string]any{"qr": "invalid or expired code"})
	slotS, sig, ok := strings.Cut(token, ".")
	slot, err := strconv.ParseInt(slotS, 10, 64)
	if !ok || err != nil {
		return 0, bad
	}
	if cur := now.Unix() / qrPeriod; slot != cur && slot != cur-1 {
		return 0, bad
	}
	key, err := s.qrKey(ctx, tid)
	if err != nil {
		return 0, wrap(err)
	}
	if !hmac.Equal([]byte(sig), []byte(qrSign(key, tid, slot))) {
		return 0, bad
	}
	return slot, nil
}

// Away is one stretch of approved leave, clipped to the asked range. It says only who is away
// and when: no leave type, reason or request, so any colleague may read it.
type Away struct {
	UserID string `json:"user_id"`
	From   string `json:"from"` // inclusive YYYY-MM-DD
	To     string `json:"to"`
	Name   string `json:"name"`
}

const maxAwayDays, maxAwayPeople = 366, 500

// Away lists approved leave of these people (everyone in the company when empty) between from
// and to, both inclusive. For other modules, e.g. a team calendar.
func (s *Service) Away(ctx context.Context, userIDs []string, from, to string) ([]Away, error) {
	f, err1 := time.Parse("2006-01-02", from)
	t, err2 := time.Parse("2006-01-02", to)
	if err1 != nil || err2 != nil || t.Before(f) || t.Sub(f) > maxAwayDays*24*time.Hour {
		return nil, apperr.Validation.WithFields(map[string]any{"to": "from and to are YYYY-MM-DD, at most a year apart"})
	}
	if len(userIDs) > maxAwayPeople {
		return nil, apperr.Validation.WithFields(map[string]any{"user_ids": "at most 500"})
	}
	if userIDs == nil {
		userIDs = []string{}
	}
	rows, err := s.pool.Query(ctx, `SELECT r.applicant_id, GREATEST(r.form_data->>'start_date', $3), LEAST(r.form_data->>'end_date', $4),
		       COALESCE(NULLIF(u.display_name, ''), r.applicant_id)
		FROM approval_requests r JOIN approval_definitions d ON d.id = r.definition_id JOIN users u ON u.id = r.applicant_id
		WHERE r.tenant_id=$1 AND r.status='approved' AND d.kind='leave'
		  AND (cardinality($2::text[]) = 0 OR r.applicant_id = ANY($2))
		  AND r.form_data->>'start_date' <= $4 AND r.form_data->>'end_date' >= $3
		ORDER BY 1, 2`, reqctx.TenantID(ctx), userIDs, from, to)
	if err != nil {
		return nil, wrap(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Away])
	return out, wrap(err)
}
