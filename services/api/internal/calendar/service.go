package calendar

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"time"
	_ "time/tzdata" // runtime image may lack /usr/share/zoneinfo

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/reqctx"
)

// WorkspaceMembers resolves a user's active role in a tenant (workspace.Service).
type WorkspaceMembers interface {
	MemberRole(ctx context.Context, tenantID, userID string) (string, error)
}

// MeetingCreator creates a video meeting for "attach a meeting" (meetings.Service
// via an adapter in app.go).
type MeetingCreator interface {
	CreateMeetingID(ctx context.Context, title string) (string, error)
}

// Notifier writes idempotent inbox notifications (notifications.Service via an
// adapter in app.go).
type Notifier interface {
	Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, eventID string, data map[string]any) error
}

type Service struct {
	store    *store
	members  WorkspaceMembers
	meetings MeetingCreator
	notify   Notifier
	bus      *events.Bus
	live     func(ctx context.Context, tenantID string, userIDs []string, topic string)
}

const (
	maxRange     = 92 * 24 * time.Hour
	maxAttendees = 200
	maxReminders = 5
	maxReminder  = 4 * 7 * 24 * 60 // minutes
	reminderLate = 10 * time.Minute
)

// Input is the editable part of an event (create, and full replace on PATCH).
type Input struct {
	Title       string
	Description string
	Location    string
	Start, End  time.Time
	AllDay      bool
	Timezone    string
	Recurrence  *Recurrence
	Visibility  string
	AttendeeIDs []string
	WithMeeting bool
	Reminders   []int
	RoomID      string   // book this meeting room for the event (one-off events only)
	CompanyWide bool     // invite everyone; boss, admins and department heads only
	DeptIDs     []string // invite everyone in these departments (and below)
}

// normalize validates input and returns the resolved location. All-day events
// are snapped to local midnights: start down, end (exclusive) up.
func (s *Service) normalize(ctx context.Context, in *Input) (*time.Location, error) {
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" {
		return nil, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	if in.Timezone == "" {
		in.Timezone = "Asia/Ho_Chi_Minh"
	}
	loc, err := time.LoadLocation(in.Timezone)
	if err != nil {
		return nil, apperr.Validation.WithFields(map[string]any{"timezone": "unknown IANA zone"})
	}
	if in.AllDay {
		ls := in.Start.In(loc)
		in.Start = time.Date(ls.Year(), ls.Month(), ls.Day(), 0, 0, 0, 0, loc)
		le := in.End.In(loc)
		end := time.Date(le.Year(), le.Month(), le.Day(), 0, 0, 0, 0, loc)
		if end.Before(le) || !end.After(in.Start) {
			end = time.Date(le.Year(), le.Month(), le.Day()+1, 0, 0, 0, 0, loc)
		}
		in.End = end
	}
	if !in.End.After(in.Start) {
		return nil, apperr.Validation.WithFields(map[string]any{"end": "must be after start"})
	}
	if in.End.Sub(in.Start) > 31*24*time.Hour {
		return nil, apperr.Validation.WithFields(map[string]any{"end": "an event may last at most 31 days"})
	}
	if in.Recurrence != nil {
		if err := in.Recurrence.normalize(); err != nil {
			return nil, err
		}
	}
	if in.Visibility == "" {
		in.Visibility = "default"
	}
	if len(in.Reminders) > maxReminders {
		return nil, apperr.Validation.WithFields(map[string]any{"reminders": "at most 5"})
	}
	seen := map[int]bool{}
	rem := []int{}
	for _, m := range in.Reminders {
		if m < 0 || m > maxReminder {
			return nil, apperr.Validation.WithFields(map[string]any{"reminders": "0-40320 minutes"})
		}
		if !seen[m] {
			seen[m] = true
			rem = append(rem, m)
		}
	}
	sort.Ints(rem)
	in.Reminders = rem

	// Invitees: unique active workspace members other than the organizer.
	me, tid := reqctx.UserID(ctx), reqctx.TenantID(ctx)
	uniq := map[string]bool{}
	ids := []string{}
	for _, uid := range in.AttendeeIDs {
		uid = strings.TrimSpace(uid)
		if uid == "" || uid == me || uniq[uid] {
			continue
		}
		if _, err := s.members.MemberRole(ctx, tid, uid); err != nil {
			return nil, apperr.Validation.WithFields(map[string]any{"attendee_ids": "not a workspace member: " + uid})
		}
		uniq[uid] = true
		ids = append(ids, uid)
	}
	// Departments and the whole company come from the server's own lists: no per-person check.
	var more []string
	if len(in.DeptIDs) > 0 {
		if more, err = orgtree.DepartmentUsers(ctx, s.store.db, tid, in.DeptIDs); err != nil {
			return nil, apperr.Internal.WithCause(err)
		}
	}
	if in.CompanyWide {
		if err := s.mayInviteCompany(ctx); err != nil {
			return nil, err
		}
		all, err := s.store.activeMembers(ctx, tid)
		if err != nil {
			return nil, apperr.Internal.WithCause(err)
		}
		more = append(more, all...)
	}
	for _, uid := range more {
		if uid != me && !uniq[uid] {
			uniq[uid] = true
			ids = append(ids, uid)
		}
	}
	if len(ids) > maxAttendees && !in.CompanyWide {
		return nil, apperr.Validation.WithFields(map[string]any{"attendee_ids": "at most 200"})
	}
	in.AttendeeIDs = ids
	if in.RoomID != "" && in.Recurrence != nil {
		return nil, apperr.Validation.WithFields(map[string]any{"room_id": "a room is booked for one-off events only"})
	}
	return loc, nil
}

// mayInviteCompany: the boss, admins and department heads may call the whole company together.
func (s *Service) mayInviteCompany(ctx context.Context) error {
	if t, ok := reqctx.TenantFrom(ctx); ok && (t.Role == "OWNER" || t.Role == "ADMIN") {
		return nil
	}
	lead, err := orgtree.Leads(ctx, s.store.db, reqctx.TenantID(ctx), reqctx.UserID(ctx))
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if !lead {
		return apperr.Forbidden.WithMessage("Chỉ sếp, quản trị viên và trưởng phòng mới mời được cả công ty")
	}
	return nil
}

// storeErr keeps the store's own app errors (room taken, no such room) and hides the rest.
func storeErr(err error) error {
	var ae *apperr.Error
	if errors.As(err, &ae) {
		return err
	}
	return apperr.Internal.WithCause(err)
}

func toInt32(in []int) []int32 {
	out := make([]int32, len(in))
	for i, v := range in {
		out[i] = int32(v)
	}
	return out
}

func (s *Service) publish(ctx context.Context, typ string, e Event) {
	if s.bus == nil {
		return
	}
	s.bus.Publish(ctx, events.Event{
		TenantID: e.TenantID, Type: typ,
		Actor:    events.Actor{ID: reqctx.UserID(ctx)},
		Resource: events.Resource{Type: "calendar_event", ID: e.ID},
		Payload:  map[string]any{"title": e.Title, "start": e.StartAt, "end": e.EndAt},
	})
}

func whenText(e Event, start time.Time) string {
	loc, err := time.LoadLocation(e.Timezone)
	if err != nil {
		loc = time.UTC
	}
	if e.AllDay {
		return start.In(loc).Format("02/01/2006") + " (cả ngày)"
	}
	return start.In(loc).Format("15:04 02/01/2006")
}

func (s *Service) Create(ctx context.Context, in Input) (Event, error) {
	if _, err := s.normalize(ctx, &in); err != nil {
		return Event{}, err
	}
	e := Event{
		ID: id.New(), TenantID: reqctx.TenantID(ctx), OrganizerID: reqctx.UserID(ctx),
		Title: in.Title, Description: in.Description, Location: in.Location,
		StartAt: in.Start.UTC(), EndAt: in.End.UTC(), AllDay: in.AllDay, Timezone: in.Timezone,
		Recurrence: in.Recurrence, Exdates: []time.Time{}, Visibility: in.Visibility, Reminders: toInt32(in.Reminders),
		CompanyWide: in.CompanyWide,
	}
	if in.WithMeeting && s.meetings != nil {
		mid, err := s.meetings.CreateMeetingID(ctx, in.Title)
		if err != nil {
			return Event{}, err
		}
		e.MeetingID = &mid
	}
	if err := s.store.insert(ctx, e, in.AttendeeIDs, in.RoomID); err != nil {
		return Event{}, storeErr(err)
	}
	s.notifyInvited(ctx, e, in.AttendeeIDs)
	s.publish(ctx, "calendar.event.created", e)
	s.changed(ctx, e.TenantID, s.attendeeIDs(ctx, e.ID))
	return s.store.byID(ctx, e.TenantID, e.ID)
}

func (s *Service) notifyInvited(ctx context.Context, e Event, users []string) {
	if s.notify == nil || len(users) == 0 {
		return
	}
	if err := s.notify.Notify(ctx, e.TenantID, users, "cal_inv:"+e.ID, "calendar.invited",
		"Lời mời: "+e.Title, whenText(e, e.StartAt), e.ID, map[string]any{"event_id": e.ID}); err != nil {
		slog.ErrorContext(ctx, "calendar: notify invite", "event", e.ID, "err", err)
	}
}

// organizerEvent loads an event and requires the caller to organise it.
func (s *Service) organizerEvent(ctx context.Context, eventID string) (Event, error) {
	e, err := s.visibleEvent(ctx, eventID)
	if err != nil {
		return Event{}, err
	}
	if e.OrganizerID != reqctx.UserID(ctx) {
		return Event{}, apperr.Forbidden.WithFields(map[string]any{"event": "only the organizer can change it"})
	}
	return e, nil
}

// visibleEvent loads an event the caller organises or is invited to; anyone
// else gets 404 so private events do not leak.
func (s *Service) visibleEvent(ctx context.Context, eventID string) (Event, error) {
	e, err := s.store.byID(ctx, reqctx.TenantID(ctx), eventID)
	if err != nil {
		return Event{}, err
	}
	if _, _, err := s.store.attendeeRSVP(ctx, eventID, reqctx.UserID(ctx)); err != nil {
		return Event{}, apperr.NotFound
	}
	return e, nil
}

func (s *Service) Get(ctx context.Context, eventID string) (Event, []Attendee, error) {
	e, err := s.visibleEvent(ctx, eventID)
	if err != nil {
		return Event{}, nil, err
	}
	as, err := s.store.attendees(ctx, eventID)
	if err != nil {
		return Event{}, nil, apperr.Internal.WithCause(err)
	}
	return e, as, nil
}

// Update replaces the event's editable fields and invitee set (whole series).
func (s *Service) Update(ctx context.Context, eventID string, in Input) (Event, error) {
	cur, err := s.organizerEvent(ctx, eventID)
	if err != nil {
		return Event{}, err
	}
	if _, err := s.normalize(ctx, &in); err != nil {
		return Event{}, err
	}
	e := cur
	e.Title, e.Description, e.Location = in.Title, in.Description, in.Location
	e.StartAt, e.EndAt, e.AllDay, e.Timezone = in.Start.UTC(), in.End.UTC(), in.AllDay, in.Timezone
	e.Visibility, e.Reminders = in.Visibility, toInt32(in.Reminders)
	e.Recurrence, e.CompanyWide = in.Recurrence, in.CompanyWide
	// Exclusions only make sense for the same series anchor.
	if e.Recurrence == nil || !cur.StartAt.Equal(e.StartAt) || cur.Recurrence == nil {
		e.Exdates = []time.Time{}
	}
	if e.Exdates == nil {
		e.Exdates = []time.Time{}
	}
	switch {
	case in.WithMeeting && e.MeetingID == nil && s.meetings != nil:
		mid, err := s.meetings.CreateMeetingID(ctx, in.Title)
		if err != nil {
			return Event{}, err
		}
		e.MeetingID = &mid
	case !in.WithMeeting:
		e.MeetingID = nil
	}
	before := s.attendeeIDs(ctx, e.ID) // people taken off the event must see it go
	added, err := s.store.update(ctx, e, in.AttendeeIDs, in.RoomID)
	if err != nil {
		return Event{}, storeErr(err)
	}
	s.notifyInvited(ctx, e, added)
	s.publish(ctx, "calendar.event.updated", e)
	s.changed(ctx, e.TenantID, append(before, s.attendeeIDs(ctx, e.ID)...))
	return s.store.byID(ctx, e.TenantID, e.ID)
}

// Delete removes the series, or one occurrence of a recurring series.
func (s *Service) Delete(ctx context.Context, eventID string, occurrence *time.Time) error {
	e, err := s.organizerEvent(ctx, eventID)
	if err != nil {
		return err
	}
	as, err := s.store.attendees(ctx, eventID)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	others := []string{}
	for _, a := range as {
		if !a.IsOrganizer && a.RSVP != "declined" {
			others = append(others, a.UserID)
		}
	}

	key, when := "cal_del:"+e.ID, whenText(e, e.StartAt)
	if occurrence != nil && e.Recurrence != nil {
		loc, _ := time.LoadLocation(e.Timezone)
		if loc == nil {
			loc = time.UTC
		}
		if !isOccurrence(e.StartAt, e.EndAt, loc, e.Recurrence, occurrence.UTC()) {
			return apperr.Validation.WithFields(map[string]any{"occurrence": "not an occurrence of this event"})
		}
		if err := s.store.addExdate(ctx, e.TenantID, e.ID, occurrence.UTC()); err != nil {
			return apperr.Internal.WithCause(err)
		}
		key = fmt.Sprintf("cal_del:%s:%d", e.ID, occurrence.Unix())
		when = whenText(e, *occurrence)
		s.publish(ctx, "calendar.event.updated", e)
	} else {
		if err := s.store.delete(ctx, e.TenantID, e.ID); err != nil {
			return apperr.Internal.WithCause(err)
		}
		s.publish(ctx, "calendar.event.deleted", e)
	}
	everyone := []string{}
	for _, a := range as {
		everyone = append(everyone, a.UserID)
	}
	s.changed(ctx, e.TenantID, everyone)
	if s.notify != nil && len(others) > 0 {
		if err := s.notify.Notify(ctx, e.TenantID, others, key, "calendar.cancelled",
			"Đã huỷ: "+e.Title, when, e.ID, map[string]any{"event_id": e.ID}); err != nil {
			slog.ErrorContext(ctx, "calendar: notify cancel", "event", e.ID, "err", err)
		}
	}
	return nil
}

func (s *Service) RSVP(ctx context.Context, eventID, status string) error {
	switch status {
	case "accepted", "tentative", "declined":
	default:
		return apperr.Validation.WithFields(map[string]any{"status": "accepted|tentative|declined"})
	}
	if _, err := s.store.byID(ctx, reqctx.TenantID(ctx), eventID); err != nil {
		return err
	}
	_, org, err := s.store.attendeeRSVP(ctx, eventID, reqctx.UserID(ctx))
	if err != nil {
		return err
	}
	if org {
		return apperr.BadRequest.WithFields(map[string]any{"status": "the organizer always attends"})
	}
	if err := s.store.setRSVP(ctx, eventID, reqctx.UserID(ctx), status); err != nil {
		return err
	}
	s.changed(ctx, reqctx.TenantID(ctx), s.attendeeIDs(ctx, eventID))
	return nil
}

// OccurrenceView is one occurrence as seen by a particular user.
type OccurrenceView struct {
	Event
	Occ    Occurrence
	UserID string
	RSVP   string
}

func checkRange(from, to time.Time) error {
	if !to.After(from) || to.Sub(from) > maxRange {
		return apperr.BadRequest.WithFields(map[string]any{"range": "to must be after from, at most 92 days"})
	}
	return nil
}

func expandRows(rows []eventRow, from, to time.Time) []OccurrenceView {
	out := []OccurrenceView{}
	for _, r := range rows {
		loc, err := time.LoadLocation(r.Timezone)
		if err != nil {
			loc = time.UTC
		}
		for _, o := range expand(r.StartAt, r.EndAt, loc, r.Recurrence, r.Exdates, from, to) {
			out = append(out, OccurrenceView{Event: r.Event, Occ: o, UserID: r.UserID, RSVP: r.RSVP})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Occ.Start.Before(out[j].Occ.Start) })
	return out
}

// List returns the caller's occurrences (organised or invited, incl. declined).
func (s *Service) List(ctx context.Context, from, to time.Time) ([]OccurrenceView, error) {
	if err := checkRange(from, to); err != nil {
		return nil, err
	}
	rows, err := s.store.rowsFor(ctx, reqctx.TenantID(ctx), []string{reqctx.UserID(ctx)}, from, to, false)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	return expandRows(rows, from, to), nil
}

// FreeBusy returns other members' non-declined occurrences. Callers mask
// private events.
func (s *Service) FreeBusy(ctx context.Context, users []string, from, to time.Time) ([]OccurrenceView, map[string]string, error) {
	if err := checkRange(from, to); err != nil {
		return nil, nil, err
	}
	if len(users) == 0 || len(users) > 20 {
		return nil, nil, apperr.BadRequest.WithFields(map[string]any{"users": "1-20 user ids"})
	}
	tid := reqctx.TenantID(ctx)
	for _, u := range users {
		if _, err := s.members.MemberRole(ctx, tid, u); err != nil {
			return nil, nil, apperr.BadRequest.WithFields(map[string]any{"users": "not a workspace member: " + u})
		}
	}
	rows, err := s.store.rowsFor(ctx, tid, users, from, to, true)
	if err != nil {
		return nil, nil, apperr.Internal.WithCause(err)
	}
	names, err := s.store.userNames(ctx, users)
	if err != nil {
		return nil, nil, apperr.Internal.WithCause(err)
	}
	return expandRows(rows, from, to), names, nil
}

// ── reminders ─────────────────────────────────────────────────────────────

// RunReminders sends due reminders every interval until ctx is cancelled.
func (s *Service) RunReminders(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		s.SendDueReminders(ctx, time.Now())
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// SendDueReminders notifies attendees whose reminder time for an occurrence
// has passed (at most reminderLate ago). Idempotent per user/occurrence/offset.
func (s *Service) SendDueReminders(ctx context.Context, now time.Time) {
	if s.notify == nil {
		return
	}
	horizon := time.Duration(maxReminder)*time.Minute + time.Hour
	rows, err := s.store.reminderCandidates(ctx, now, horizon)
	if err != nil {
		slog.ErrorContext(ctx, "calendar: reminder scan", "err", err)
		return
	}
	for _, r := range rows {
		loc, err := time.LoadLocation(r.Timezone)
		if err != nil {
			loc = time.UTC
		}
		for _, o := range expand(r.StartAt, r.EndAt, loc, r.Recurrence, r.Exdates, now.Add(-reminderLate), now.Add(horizon)) {
			if !o.Start.After(now.Add(-reminderLate)) {
				continue
			}
			for _, m := range r.Reminders {
				due := o.Start.Add(-time.Duration(m) * time.Minute)
				if due.After(now) || now.Sub(due) > reminderLate {
					continue
				}
				body := whenText(r.Event, o.Start)
				if r.Location != "" {
					body += " · " + r.Location
				}
				key := fmt.Sprintf("cal_rem:%s:%d:%d", r.ID, o.Start.Unix(), m)
				data := map[string]any{"event_id": r.ID, "occurrence_start": o.Start}
				if r.MeetingID != nil { // the note opens the waiting screen ("Vào họp")
					data["link"] = "/meetings?room=" + *r.MeetingID
					body += " · Bấm để vào họp"
				}
				if err := s.notify.Notify(ctx, r.TenantID, []string{r.UserID}, key, "calendar.reminder",
					"Sắp diễn ra: "+r.Title, body, r.ID, data); err != nil {
					slog.ErrorContext(ctx, "calendar: reminder", "event", r.ID, "err", err)
				}
			}
		}
	}
}

// MeetingStarted tells the invitees of an event that is on now (or starts
// within 30 minutes) that someone has entered its video room. Once per
// occurrence; people who declined and the one joining are left out.
func (s *Service) MeetingStarted(ctx context.Context, meetingID string) {
	if s.notify == nil {
		return
	}
	tid, me, now := reqctx.TenantID(ctx), reqctx.UserID(ctx), time.Now()
	evs, err := s.store.byMeeting(ctx, tid, meetingID)
	if err != nil {
		slog.ErrorContext(ctx, "calendar: meeting events", "meeting", meetingID, "err", err)
		return
	}
	for _, e := range evs {
		loc, err := time.LoadLocation(e.Timezone)
		if err != nil {
			loc = time.UTC
		}
		occ := expand(e.StartAt, e.EndAt, loc, e.Recurrence, e.Exdates, now, now.Add(30*time.Minute))
		if len(occ) == 0 {
			continue
		}
		as, _ := s.store.attendees(ctx, e.ID)
		var to []string
		joiner := "Có người"
		for _, a := range as {
			switch {
			case a.UserID == me:
				joiner = a.DisplayName
			case a.RSVP != "declined":
				to = append(to, a.UserID)
			}
		}
		key := fmt.Sprintf("cal_live:%s:%d", e.ID, occ[0].Start.Unix())
		if err := s.notify.Notify(ctx, tid, to, key, "calendar.meeting_started", "Đang họp: "+e.Title,
			joiner+" đã vào phòng họp. Bấm để tham gia.", e.ID,
			map[string]any{"event_id": e.ID, "link": "/meetings?room=" + meetingID, "urgent": true}); err != nil {
			slog.ErrorContext(ctx, "calendar: meeting started", "event", e.ID, "err", err)
		}
	}
}

func (s *Service) attendeeIDs(ctx context.Context, eventID string) []string {
	as, _ := s.store.attendees(ctx, eventID)
	out := make([]string, 0, len(as))
	for _, a := range as {
		out = append(out, a.UserID)
	}
	return out
}

// changed refreshes the open calendars of the organizer and the attendees.
func (s *Service) changed(ctx context.Context, tenantID string, people []string) {
	if s.live != nil && len(people) > 0 {
		s.live(ctx, tenantID, people, "calendar")
	}
}
