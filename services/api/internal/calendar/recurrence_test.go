package calendar

import (
	"testing"
	"time"
)

var hcm, _ = time.LoadLocation("Asia/Ho_Chi_Minh")
var ny, _ = time.LoadLocation("America/New_York")

func d(loc *time.Location, y int, m time.Month, day, h, min int) time.Time {
	return time.Date(y, m, day, h, min, 0, 0, loc)
}

func starts(os []Occurrence, loc *time.Location) []string {
	out := make([]string, len(os))
	for i, o := range os {
		out[i] = o.Start.In(loc).Format("2006-01-02 15:04 Mon")
	}
	return out
}

func eq(t *testing.T, got, want []string) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("got %d %v, want %d %v", len(got), got, len(want), want)
	}
	for i := range got {
		if got[i] != want[i] {
			t.Fatalf("[%d] got %q want %q (all: %v)", i, got[i], want[i], got)
		}
	}
}

func ip(n int) *int       { return &n }
func sp(s string) *string { return &s }

func TestExpandSingle(t *testing.T) {
	s, e := d(hcm, 2026, 10, 1, 9, 0), d(hcm, 2026, 10, 1, 10, 0)
	if got := expand(s, e, hcm, nil, nil, d(hcm, 2026, 10, 1, 9, 30), d(hcm, 2026, 10, 2, 0, 0)); len(got) != 1 {
		t.Fatalf("overlapping single event: %v", got)
	}
	if got := expand(s, e, hcm, nil, nil, d(hcm, 2026, 10, 1, 10, 0), d(hcm, 2026, 10, 2, 0, 0)); len(got) != 0 {
		t.Fatalf("[from,to) must exclude an event ending at from: %v", got)
	}
}

func TestExpandDailyCountAndExdate(t *testing.T) {
	s, e := d(hcm, 2026, 10, 1, 9, 0), d(hcm, 2026, 10, 1, 9, 30)
	rec := &Recurrence{Freq: "DAILY", Interval: 2, Count: ip(4)}
	ex := []time.Time{d(hcm, 2026, 10, 3, 9, 0)}
	got := expand(s, e, hcm, rec, ex, d(hcm, 2026, 9, 1, 0, 0), d(hcm, 2026, 12, 1, 0, 0))
	// count includes the excluded instance (RFC 5545 semantics)
	eq(t, starts(got, hcm), []string{"2026-10-01 09:00 Thu", "2026-10-05 09:00 Mon", "2026-10-07 09:00 Wed"})
}

func TestExpandWeeklyByWeekdayUntil(t *testing.T) {
	s, e := d(hcm, 2026, 9, 30, 14, 0), d(hcm, 2026, 9, 30, 15, 0) // Wednesday
	rec := &Recurrence{Freq: "WEEKLY", Interval: 1, ByWeekday: []int{1, 3, 5}, Until: sp("2026-10-09")}
	got := expand(s, e, hcm, rec, nil, d(hcm, 2026, 9, 1, 0, 0), d(hcm, 2026, 12, 1, 0, 0))
	eq(t, starts(got, hcm), []string{
		"2026-09-30 14:00 Wed", "2026-10-02 14:00 Fri",
		"2026-10-05 14:00 Mon", "2026-10-07 14:00 Wed", "2026-10-09 14:00 Fri",
	})
}

func TestExpandWindowFarFromStart(t *testing.T) {
	s, e := d(hcm, 2025, 1, 6, 8, 0), d(hcm, 2025, 1, 6, 8, 15) // Monday standup, open-ended
	rec := &Recurrence{Freq: "WEEKLY"}
	got := expand(s, e, hcm, rec, nil, d(hcm, 2026, 10, 5, 0, 0), d(hcm, 2026, 10, 12, 0, 0))
	eq(t, starts(got, hcm), []string{"2026-10-05 08:00 Mon"})
}

func TestExpandMonthlySkipsShortMonths(t *testing.T) {
	s, e := d(hcm, 2026, 1, 31, 10, 0), d(hcm, 2026, 1, 31, 11, 0)
	rec := &Recurrence{Freq: "MONTHLY", Count: ip(3)}
	got := expand(s, e, hcm, rec, nil, d(hcm, 2026, 1, 1, 0, 0), d(hcm, 2027, 1, 1, 0, 0))
	eq(t, starts(got, hcm), []string{"2026-01-31 10:00 Sat", "2026-03-31 10:00 Tue", "2026-05-31 10:00 Sun"})
}

func TestExpandKeepsWallClockAcrossDST(t *testing.T) {
	s, e := d(ny, 2026, 10, 30, 9, 0), d(ny, 2026, 10, 30, 10, 0) // DST ends Nov 1
	rec := &Recurrence{Freq: "DAILY", Count: ip(4)}
	got := expand(s, e, ny, rec, nil, d(ny, 2026, 10, 1, 0, 0), d(ny, 2026, 12, 1, 0, 0))
	eq(t, starts(got, ny), []string{"2026-10-30 09:00 Fri", "2026-10-31 09:00 Sat", "2026-11-01 09:00 Sun", "2026-11-02 09:00 Mon"})
	if got[0].End.Sub(got[0].Start) != time.Hour || got[3].End.Sub(got[3].Start) != time.Hour {
		t.Fatal("duration must be preserved")
	}
}

func TestNormalizeRejectsBadInput(t *testing.T) {
	bad := []Recurrence{
		{Freq: "HOURLY"},
		{Freq: "WEEKLY", ByWeekday: []int{7}},
		{Freq: "DAILY", Count: ip(0)},
		{Freq: "DAILY", Until: sp("31/12/2026")},
		{Freq: "DAILY", Until: sp("2026-12-31"), Count: ip(3)},
	}
	for _, r := range bad {
		r := r
		if err := r.normalize(); err == nil {
			t.Fatalf("expected error for %+v", r)
		}
	}
	ok := Recurrence{Freq: "WEEKLY", ByWeekday: []int{5, 1, 5}}
	if err := ok.normalize(); err != nil || ok.Interval != 1 || len(ok.ByWeekday) != 2 || ok.ByWeekday[0] != 1 {
		t.Fatalf("normalize: %v %+v", err, ok)
	}
}

func TestIsOccurrence(t *testing.T) {
	s, e := d(hcm, 2026, 10, 1, 9, 0), d(hcm, 2026, 10, 1, 10, 0)
	rec := &Recurrence{Freq: "DAILY"}
	if !isOccurrence(s, e, hcm, rec, d(hcm, 2026, 10, 4, 9, 0).UTC()) {
		t.Fatal("Oct 4 09:00 is an occurrence")
	}
	if isOccurrence(s, e, hcm, rec, d(hcm, 2026, 10, 4, 9, 30).UTC()) {
		t.Fatal("09:30 is not an occurrence start")
	}
}
