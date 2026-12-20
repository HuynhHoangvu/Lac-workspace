package calendar

import (
	"sort"
	"time"

	"github.com/lark-platform/api/shared/apperr"
)

// Recurrence is a small subset of RFC 5545 RRULE (docs/CALENDAR.md §2).
type Recurrence struct {
	Freq      string  `json:"freq"`                 // DAILY | WEEKLY | MONTHLY | YEARLY
	Interval  int     `json:"interval,omitempty"`   // >= 1, default 1
	ByWeekday []int   `json:"by_weekday,omitempty"` // WEEKLY only; 0=Sunday..6=Saturday
	Until     *string `json:"until,omitempty"`      // YYYY-MM-DD, inclusive, in the event timezone
	Count     *int    `json:"count,omitempty"`      // total occurrences incl. excluded ones
}

const (
	maxCount      = 500
	maxIterations = 20000 // guards against pathological series scanned from far in the past
)

func (r *Recurrence) normalize() error {
	switch r.Freq {
	case "DAILY", "WEEKLY", "MONTHLY", "YEARLY":
	default:
		return apperr.Validation.WithFields(map[string]any{"recurrence.freq": "DAILY|WEEKLY|MONTHLY|YEARLY"})
	}
	if r.Interval <= 0 {
		r.Interval = 1
	}
	if r.Interval > 365 {
		return apperr.Validation.WithFields(map[string]any{"recurrence.interval": "1-365"})
	}
	if r.Freq != "WEEKLY" {
		r.ByWeekday = nil
	}
	seen := map[int]bool{}
	days := r.ByWeekday[:0]
	for _, d := range r.ByWeekday {
		if d < 0 || d > 6 {
			return apperr.Validation.WithFields(map[string]any{"recurrence.by_weekday": "0-6"})
		}
		if !seen[d] {
			seen[d] = true
			days = append(days, d)
		}
	}
	sort.Ints(days)
	r.ByWeekday = days
	if r.Until != nil {
		if _, err := time.Parse("2006-01-02", *r.Until); err != nil {
			return apperr.Validation.WithFields(map[string]any{"recurrence.until": "YYYY-MM-DD"})
		}
	}
	if r.Count != nil && (*r.Count < 1 || *r.Count > maxCount) {
		return apperr.Validation.WithFields(map[string]any{"recurrence.count": "1-500"})
	}
	if r.Until != nil && r.Count != nil {
		return apperr.Validation.WithFields(map[string]any{"recurrence": "use until or count, not both"})
	}
	return nil
}

// Occurrence is one concrete instance of an event.
type Occurrence struct {
	Start, End time.Time
}

// expand returns the occurrences of a series that overlap [from, to), in
// order. Each occurrence keeps the series' local wall-clock time in loc and
// its duration. A nil rec yields the single base occurrence.
func expand(start, end time.Time, loc *time.Location, rec *Recurrence, exdates []time.Time, from, to time.Time) []Occurrence {
	dur := end.Sub(start)
	overlaps := func(s time.Time) bool { return s.Before(to) && s.Add(dur).After(from) }
	if rec == nil {
		if overlaps(start) {
			return []Occurrence{{start, end}}
		}
		return nil
	}

	excluded := make(map[int64]bool, len(exdates))
	for _, x := range exdates {
		excluded[x.Unix()] = true
	}
	ls := start.In(loc)
	var untilEnd time.Time
	if rec.Until != nil {
		u, _ := time.ParseInLocation("2006-01-02", *rec.Until, loc)
		untilEnd = u.AddDate(0, 0, 1)
	}
	at := func(y int, m time.Month, d int) time.Time {
		return time.Date(y, m, d, ls.Hour(), ls.Minute(), ls.Second(), 0, loc)
	}

	iv := rec.Interval
	if iv < 1 {
		iv = 1
	}
	var out []Occurrence
	generated := 0
	// emit handles one candidate; it returns false when the series is over.
	emit := func(c time.Time) bool {
		if c.Before(start) {
			return true
		}
		if !untilEnd.IsZero() && !c.Before(untilEnd) {
			return false
		}
		if rec.Count != nil && generated >= *rec.Count {
			return false
		}
		if !c.Before(to) {
			return false
		}
		generated++
		if !excluded[c.Unix()] && overlaps(c) {
			out = append(out, Occurrence{c.UTC(), c.Add(dur).UTC()})
		}
		return true
	}

	for p := 0; p < maxIterations; p++ {
		switch rec.Freq {
		case "DAILY":
			if !emit(at(ls.Year(), ls.Month(), ls.Day()+p*iv)) {
				return out
			}
		case "WEEKLY":
			days := rec.ByWeekday
			if len(days) == 0 {
				days = []int{int(ls.Weekday())}
			}
			weekStart := ls.Day() - int(ls.Weekday()) + 7*iv*p
			for _, wd := range days {
				if !emit(at(ls.Year(), ls.Month(), weekStart+wd)) {
					return out
				}
			}
		case "MONTHLY":
			c := at(ls.Year(), ls.Month()+time.Month(p*iv), ls.Day())
			if c.Day() != ls.Day() { // e.g. the 31st in a 30-day month: skip
				continue
			}
			if !emit(c) {
				return out
			}
		case "YEARLY":
			c := at(ls.Year()+p*iv, ls.Month(), ls.Day())
			if c.Day() != ls.Day() { // Feb 29 in a non-leap year
				continue
			}
			if !emit(c) {
				return out
			}
		}
	}
	return out
}

// isOccurrence reports whether t is the start of a (non-excluded or excluded)
// occurrence of the series — used to validate "delete this occurrence".
func isOccurrence(start, end time.Time, loc *time.Location, rec *Recurrence, t time.Time) bool {
	for _, o := range expand(start, end, loc, rec, nil, t, t.Add(time.Second)) {
		if o.Start.Equal(t) {
			return true
		}
	}
	return false
}
