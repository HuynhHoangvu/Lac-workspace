package app

import (
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/admin"
	"github.com/lark-platform/api/internal/approval"
	"github.com/lark-platform/api/internal/attendance"
	"github.com/lark-platform/api/internal/calendar"
	"github.com/lark-platform/api/internal/crm"
	"github.com/lark-platform/api/internal/meegle"
	"github.com/lark-platform/api/internal/notifications"
	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/reqctx"
)

// homeModule serves GET /home: the day's work for the caller in one request. Every block is
// read through the owning module's service, so what it returns, counts included, is exactly what
// that module would show the caller. A block the caller may not see, or whose product the admin
// switched off, is left out rather than failing the page.
type homeModule struct {
	db       *pgxpool.Pool
	admin    *admin.Service
	approval *approval.Service
	attend   *attendance.Service
	calendar *calendar.Service
	meegle   *meegle.Service
	crm      *crm.Service
	notices  *notifications.Service
	require  func(http.Handler) http.Handler
	tenant   func(http.Handler) http.Handler
	vn       *time.Location
}

func (m *homeModule) Name() string { return "home" }

func (m *homeModule) Routes(r chi.Router) {
	r.With(m.require, m.tenant).Get("/home", m.get)
}

var _ internal.Module = (*homeModule)(nil)

type homeItem struct {
	ID    string    `json:"id"`
	Title string    `json:"title"`
	Sub   string    `json:"sub,omitempty"`
	At    time.Time `json:"at,omitzero"`
	Due   string    `json:"due,omitempty"`
	Flag  string    `json:"flag,omitempty"` // overdue, soon, live, ...
	Join  string    `json:"join,omitempty"` // video room of a meeting that is not over
}

type homeBlock struct {
	Count int        `json:"count"`
	Items []homeItem `json:"items"`
}

type homeAway struct {
	UserID string `json:"user_id"`
	Name   string `json:"name"`
	From   string `json:"from"`
	To     string `json:"to"`
	InTeam bool   `json:"in_team"`
}

func (m *homeModule) get(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	t, _ := reqctx.TenantFrom(ctx)
	uid := reqctx.UserID(ctx)
	ident, _ := reqctx.IdentityFrom(ctx)
	// on: the product is enabled and, for a bearer key, its read scope was granted.
	on := func(product string) bool {
		return ident.HasScope(product+".read") && m.admin.ProductOn(ctx, t.ID, product)
	}
	// ok drops a block the owning service refused; anything else is logged and dropped too.
	ok := func(block string, err error) bool {
		if err == nil {
			return true
		}
		if apperr.As(err).Status != http.StatusForbidden {
			slog.Warn("home block", "block", block, "err", err)
		}
		return false
	}
	now := time.Now().In(m.vn)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, m.vn)
	day := today.Format("2006-01-02")

	team, _ := orgtree.ManagedUsers(ctx, m.db, t.ID, uid)
	hr, _ := orgtree.IsHR(ctx, m.db, t.ID, uid)
	admin := t.Role == "OWNER" || t.Role == "ADMIN"
	out := map[string]any{"role": map[string]bool{"admin": admin, "head": len(team) > 0, "hr": hr}, "date": day}

	if on("attendance") {
		if v, err := m.attend.Today(ctx); ok("attendance", err) {
			a := map[string]any{"shift": v.Shift, "auto_open": v.AutoOpen, "due": v.Due}
			for _, rec := range v.Records {
				if rec.Status != "rejected" {
					a["last_kind"], a["last_at"] = rec.Kind, rec.At
				}
			}
			out["attendance"] = a
		}
		if recs, err := m.attend.Pending(ctx); ok("attendance.pending", err) {
			b := homeBlock{Count: len(recs), Items: []homeItem{}}
			for _, rec := range recs[:min(len(recs), 5)] {
				b.Items = append(b.Items, homeItem{ID: rec.ID, Title: rec.UserName, Sub: rec.Reason, At: rec.At})
			}
			out["attendance_review"] = b
		}
		if sum, err := m.attend.AdminSummary(ctx, now.Format("2006-01")); ok("attendance.summary", err) {
			s := map[string]int{"people": len(sum), "outside_zone": 0, "pending": 0, "rejected": 0}
			for _, e := range sum {
				s["outside_zone"] += e.OutsideZone
				s["pending"] += e.Pending
				s["rejected"] += e.Rejected
			}
			out["exceptions"] = map[string]any{"scope": map[bool]string{true: "all", false: "team"}[admin || hr], "month": now.Format("2006-01"), "totals": s}
		}
		to := today.AddDate(0, 0, 7).Format("2006-01-02")
		if list, err := m.attend.Away(ctx, nil, day, to); ok("attendance.away", err) {
			out["away"] = m.awayNames(list, team)
		}
	}

	if on("calendar") {
		if occs, err := m.calendar.List(ctx, today, today.AddDate(0, 0, 1)); ok("calendar", err) {
			b := homeBlock{Items: []homeItem{}}
			for _, o := range occs {
				if o.RSVP == "declined" {
					continue
				}
				it := homeItem{ID: o.ID, Title: o.Title, Sub: o.Location, At: o.Occ.Start}
				if o.MeetingID != nil {
					it.Flag = "meeting"
					if o.Occ.End.After(time.Now()) {
						it.Join = "/meetings?room=" + *o.MeetingID
					}
				}
				b.Items = append(b.Items, it)
			}
			b.Count = len(b.Items)
			out["events"] = b
		}
	}

	if on("meegle") {
		if tasks, err := m.meegle.MyTasks(ctx, 100, 0); ok("meegle", err) {
			b := homeBlock{Count: len(tasks), Items: []homeItem{}}
			soon := today.AddDate(0, 0, 2).Format("2006-01-02")
			overdue := 0
			for _, tk := range tasks {
				it := homeItem{ID: tk.ID, Title: tk.Title, Sub: tk.ProjectName}
				if tk.DueDate != nil && *tk.DueDate != "" {
					it.Due = *tk.DueDate
					switch {
					case it.Due < day:
						it.Flag = "overdue"
						overdue++
					case it.Due <= soon:
						it.Flag = "soon"
					}
				}
				b.Items = append(b.Items, it)
			}
			// Overdue first, then nearest due date, then the undated.
			slices.SortStableFunc(b.Items, func(a, c homeItem) int {
				switch {
				case a.Due == "" && c.Due != "":
					return 1
				case a.Due != "" && c.Due == "":
					return -1
				}
				return compareStr(a.Due, c.Due)
			})
			b.Items = b.Items[:min(len(b.Items), 6)]
			out["tasks"] = map[string]any{"count": b.Count, "overdue": overdue, "items": b.Items}
		}
	}

	if on("crm") {
		if deals, err := m.crm.Due(ctx); ok("crm", err) {
			b := homeBlock{Count: len(deals), Items: []homeItem{}}
			overdue := 0
			for _, d := range deals {
				it := homeItem{ID: d.ID, Title: d.Customer, Sub: strings.TrimSpace(d.Next.DueTime + " " + d.Next.Title), Due: d.Next.DueOn}
				if it.Due < day {
					it.Flag = "overdue"
					overdue++
				}
				b.Items = append(b.Items, it)
			}
			out["customers"] = map[string]any{"count": b.Count, "overdue": overdue, "items": b.Items[:min(len(b.Items), 5)]}
		}
	}

	if on("approval") {
		if reqs, err := m.approval.Requests(ctx, "mine", ""); ok("approval.mine", err) {
			b := homeBlock{Items: []homeItem{}}
			for _, q := range reqs {
				if q.Status == "pending" {
					b.Count++
				}
			}
			for _, q := range reqs[:min(len(reqs), 5)] {
				b.Items = append(b.Items, homeItem{ID: q.ID, Title: q.Title, Sub: q.Status, At: q.UpdatedAt})
			}
			out["requests"] = b
		}
		if reqs, err := m.approval.Requests(ctx, "pending", "pending"); ok("approval.pending", err) {
			b := homeBlock{Count: len(reqs), Items: []homeItem{}}
			slices.SortStableFunc(reqs, func(a, c approval.Request) int { // overdue first, then oldest
				switch {
				case a.Overdue != c.Overdue:
					if a.Overdue {
						return -1
					}
					return 1
				}
				return a.CreatedAt.Compare(c.CreatedAt)
			})
			overdue := 0
			for _, q := range reqs {
				if q.Overdue {
					overdue++
				}
			}
			for _, q := range reqs[:min(len(reqs), 6)] {
				it := homeItem{ID: q.ID, Title: q.Title, Sub: q.ApplicantName + " · " + q.DefinitionName, At: q.CreatedAt}
				if q.Overdue {
					it.Flag = "overdue"
				}
				b.Items = append(b.Items, it)
			}
			out["approvals"] = map[string]any{"count": b.Count, "overdue": overdue, "items": b.Items}
		}
	}

	if anns, err := m.notices.Announcements(ctx, "inbox"); ok("announcements", err) {
		b := homeBlock{Items: []homeItem{}}
		for _, a := range anns {
			if a.Mine || a.MyAckedAt != nil || (!a.RequireAck && a.MyReadAt != nil) {
				continue
			}
			b.Count++
			if len(b.Items) < 5 {
				it := homeItem{ID: a.ID, Title: a.Title, Sub: a.SenderName, At: a.CreatedAt}
				if a.RequireAck {
					it.Flag = "ack"
				}
				b.Items = append(b.Items, it)
			}
		}
		out["notices"] = b
	}
	httpx.OK(w, out)
}

func compareStr(a, b string) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

// awayNames adds display names to the away list. Names are all a colleague learns: no leave
// type, reason or request (see attendance.Away).
func (m *homeModule) awayNames(list []attendance.Away, team []string) []homeAway {
	out := []homeAway{}
	if len(list) == 0 {
		return out
	}
	for _, a := range list {
		out = append(out, homeAway{UserID: a.UserID, Name: a.Name, From: a.From, To: a.To, InTeam: slices.Contains(team, a.UserID)})
	}
	// Own team first, then by start date; cap so the page stays light.
	slices.SortStableFunc(out, func(a, b homeAway) int {
		if a.InTeam != b.InTeam {
			if a.InTeam {
				return -1
			}
			return 1
		}
		return compareStr(a.From, b.From)
	})
	return out[:min(len(out), 30)]
}

func homeLoc() *time.Location {
	if l, err := time.LoadLocation("Asia/Ho_Chi_Minh"); err == nil {
		return l
	}
	return time.FixedZone("ICT", 7*3600)
}
