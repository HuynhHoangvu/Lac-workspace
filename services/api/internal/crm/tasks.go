package crm

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/reqctx"
)

type TaskInput struct {
	Title      string `json:"title" validate:"required,max=200"`
	DueOn      string `json:"due_on" validate:"required,len=10"`
	DueTime    string `json:"due_time" validate:"omitempty,len=5"`
	AssigneeID string `json:"assignee_id" validate:"max=64"` // "" is the customer's owner
	Replace    string `json:"replace" validate:"max=64"`     // finish this task and plan the new one instead
}

func scanTask(r pgx.Rows, t *Task) error {
	return r.Scan(&t.ID, &t.DealID, &t.Title, &t.AssigneeID, &t.DueOn, &t.DueTime)
}

func (in TaskInput) check() error {
	if err := checkDate(in.DueOn); err != nil {
		return err
	}
	if in.DueTime != "" {
		if _, err := time.Parse("15:04", in.DueTime); err != nil {
			return apperr.Validation.WithMessage("Giờ chưa đúng.")
		}
	}
	return nil
}

func insertTask(ctx context.Context, tx pgx.Tx, dealID string, in TaskInput, assignee *string) error {
	// Planning something for yourself today needs no reminder a minute later.
	me := reqctx.UserID(ctx)
	known := in.DueTime == "" && in.DueOn <= time.Now().In(vn).Format("2006-01-02") && same(assignee, &me)
	_, err := tx.Exec(ctx, `INSERT INTO crm_tasks (id, tenant_id, deal_id, title, assignee_id, due_on, due_time, created_by, reminded_at)
		VALUES ($1,$2,$3,$4,$5,$6::date,NULLIF($7,'')::time,$8,CASE WHEN $9 THEN now() END)`,
		id.New(), reqctx.TenantID(ctx), dealID, strings.TrimSpace(in.Title), assignee, in.DueOn, in.DueTime, me, known)
	return err
}

// touch is the frame of notes, calls and tasks: anyone who sees the deal and is not a viewer may
// add them, also a colleague who only holds one task on it.
func (s *Service) touch(ctx context.Context, dealID string, fn func(tx pgx.Tx, a Access, d Deal) error) (DealPage, error) {
	a, err := s.writer(ctx)
	if err != nil {
		return DealPage{}, err
	}
	err = s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		d, err := s.dealByID(ctx, tx, a, dealID)
		if err != nil {
			return err
		}
		return fn(tx, a, d)
	})
	if err != nil {
		return DealPage{}, err
	}
	p, err := s.DealPage(ctx, dealID)
	if apperr.As(err).Status == 404 { // finished the one task that showed them this customer
		return DealPage{}, nil
	}
	return p, err
}

func (s *Service) AddTask(ctx context.Context, dealID string, in TaskInput) (DealPage, error) {
	if err := in.check(); err != nil {
		return DealPage{}, err
	}
	told := ""
	p, err := s.touch(ctx, dealID, func(tx pgx.Tx, a Access, d Deal) error {
		who := d.customerOwner
		if in.AssigneeID != "" && !same(who, &in.AssigneeID) {
			to, err := s.newOwner(ctx, a, in.AssigneeID)
			if err != nil {
				return err
			}
			who = to
		}
		if who == nil {
			who = &a.UserID
		}
		if in.Replace != "" {
			if _, err := tx.Exec(ctx, `UPDATE crm_tasks SET done_at=now() WHERE tenant_id=$1 AND deal_id=$2 AND id=$3 AND done_at IS NULL`,
				reqctx.TenantID(ctx), dealID, in.Replace); err != nil {
				return err
			}
		}
		if err := insertTask(ctx, tx, dealID, in, who); err != nil {
			return err
		}
		if *who != a.UserID {
			told = *who
		}
		at := dmy(in.DueOn)
		if in.DueTime != "" {
			at = in.DueTime + " " + at
		}
		return record(ctx, tx, dealID, "event", "Đặt việc: "+strings.TrimSpace(in.Title)+", "+at)
	})
	if err == nil && told != "" {
		s.tell(ctx, reqctx.TenantID(ctx), told, "crm.task:"+dealID+":"+id.New(), "crm.assigned",
			"Việc mới: "+in.Title, p.Customer.Name+", hạn "+dmy(in.DueOn), dealID, false)
	}
	return p, err
}

func (s *Service) FinishTask(ctx context.Context, taskID string) (DealPage, error) {
	var dealID string
	if err := s.db.QueryRow(ctx, `SELECT deal_id FROM crm_tasks WHERE tenant_id=$1 AND id=$2`, reqctx.TenantID(ctx), taskID).Scan(&dealID); err != nil {
		return DealPage{}, apperr.NotFound
	}
	return s.touch(ctx, dealID, func(tx pgx.Tx, _ Access, _ Deal) error {
		done, err := collect(ctx, tx, `UPDATE crm_tasks SET done_at=now() WHERE tenant_id=$1 AND id=$2 AND done_at IS NULL RETURNING title`,
			func(r pgx.Rows, v *string) error { return r.Scan(v) }, reqctx.TenantID(ctx), taskID)
		if err != nil || len(done) == 0 {
			return err // someone else finished it first
		}
		return record(ctx, tx, dealID, "event", "Xong việc: "+done[0])
	})
}

type NoteInput struct {
	Body     string   `json:"body" validate:"required,max=5000"`
	Mentions []string `json:"mentions" validate:"max=20"`
}

// AddNote writes to the deal's log and tells the colleagues named in it, if they may open it.
func (s *Service) AddNote(ctx context.Context, dealID string, in NoteInput) (DealPage, error) {
	body := strings.TrimSpace(in.Body)
	if body == "" {
		return DealPage{}, apperr.Validation.WithMessage("Hãy nhập nội dung.")
	}
	p, err := s.touch(ctx, dealID, func(tx pgx.Tx, _ Access, _ Deal) error { return record(ctx, tx, dealID, "note", body) })
	if err != nil {
		return p, err
	}
	tid, me := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	policy, err := s.policy(ctx, tid)
	if err != nil {
		return p, nil //nolint:nilerr // the note is saved; only the mentions are lost
	}
	for _, uid := range in.Mentions {
		if uid == me || !s.mayOpen(ctx, tid, uid, policy, dealID) {
			continue
		}
		s.tell(ctx, tid, uid, "crm.mention:"+p.Activities[0].ID, "crm.mention", s.name(ctx, me)+" nhắc bạn ở "+p.Customer.Name, short(body), dealID, false)
	}
	return p, nil
}

func (s *Service) mayOpen(ctx context.Context, tid, userID string, p Policy, dealID string) bool {
	a, err := s.accessOf(ctx, tid, userID, p)
	if err != nil || a.Role == "" {
		return false
	}
	_, err = s.dealByID(ctx, s.db, a, dealID)
	return err == nil
}

// Readers are the colleagues who can be named in a note: everyone else who may open the deal.
func (s *Service) Readers(ctx context.Context, dealID string) ([]Person, error) {
	a, err := s.reader(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := s.dealByID(ctx, s.db, a, dealID); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	ids, err := s.members(ctx, tid)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	out := []Person{}
	for _, uid := range ids {
		if uid != a.UserID && s.mayOpen(ctx, tid, uid, a.Policy, dealID) {
			out = append(out, Person{ID: uid, Name: s.name(ctx, uid)})
		}
	}
	return out, nil
}

type FileInput struct {
	FileID string `json:"file_id" validate:"required,max=64"`
}

// AttachFile puts an uploaded file in the deal's log. Whoever sees the deal may open it.
func (s *Service) AttachFile(ctx context.Context, dealID string, in FileInput) (DealPage, error) {
	ready, err := s.files.AllReady(ctx, []string{in.FileID})
	if err != nil {
		return DealPage{}, err
	}
	if !ready {
		return DealPage{}, apperr.Validation.WithMessage("Tệp chưa tải lên xong. Hãy thử lại.")
	}
	return s.touch(ctx, dealID, func(tx pgx.Tx, _ Access, _ Deal) error {
		if err := record(ctx, tx, dealID, "file", ""); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE record_activities r SET file_id=f.id, body=f.filename FROM files f
			WHERE f.tenant_id=$1 AND f.id=$3 AND r.id=(SELECT id FROM record_activities
				WHERE tenant_id=$1 AND record_type='crm_deal' AND record_id=$2 AND kind='file' AND file_id IS NULL AND body='' ORDER BY created_at DESC LIMIT 1)`,
			reqctx.TenantID(ctx), dealID, in.FileID)
		return err
	})
}

// FileURL signs a link to a file of a deal the caller sees.
func (s *Service) FileURL(ctx context.Context, dealID, fileID string) (string, error) {
	a, err := s.reader(ctx)
	if err != nil {
		return "", err
	}
	if _, err := s.dealByID(ctx, s.db, a, dealID); err != nil {
		return "", err
	}
	var on bool
	if err := s.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM record_activities WHERE tenant_id=$1 AND record_type='crm_deal' AND record_id=$2 AND file_id=$3)`,
		reqctx.TenantID(ctx), dealID, fileID).Scan(&on); err != nil {
		return "", apperr.Internal.WithCause(err)
	}
	if !on {
		return "", apperr.NotFound
	}
	_, url, err := s.files.Open(ctx, fileID)
	return url, err
}

type CallInput struct {
	Result string     `json:"result" validate:"required,oneof=talked no_answer callback"`
	Note   string     `json:"note" validate:"max=2000"`
	Next   *TaskInput `json:"next"`
}

var callText = map[string]string{"talked": "Đã nói chuyện", "no_answer": "Không nghe máy", "callback": "Khách hẹn gọi lại"}

// LogCall records how a call went, closes the caller's task that was due, and plans the next one.
func (s *Service) LogCall(ctx context.Context, dealID string, in CallInput) (DealPage, error) {
	if in.Next != nil {
		if err := in.Next.check(); err != nil {
			return DealPage{}, err
		}
	}
	return s.touch(ctx, dealID, func(tx pgx.Tx, a Access, d Deal) error {
		body := "Gọi điện: " + callText[in.Result]
		if n := strings.TrimSpace(in.Note); n != "" {
			body += ". " + n
		}
		if err := record(ctx, tx, dealID, "call", body); err != nil {
			return err
		}
		if d.Next != nil && d.Next.DueOn <= s.today() && same(d.Next.AssigneeID, &a.UserID) {
			if _, err := tx.Exec(ctx, `UPDATE crm_tasks SET done_at=now() WHERE id=$1`, d.Next.ID); err != nil {
				return err
			}
		}
		if in.Next == nil {
			return nil
		}
		return insertTask(ctx, tx, dealID, *in.Next, &a.UserID)
	})
}

type MeetingInput struct {
	Title    string `json:"title" validate:"required,max=200"`
	Location string `json:"location" validate:"max=300"`
	On       string `json:"on" validate:"required,len=10"`
	At       string `json:"at" validate:"required,len=5"`
	Minutes  int    `json:"minutes" validate:"min=15,max=480"`
}

// Meet books an appointment in the caller's calendar and makes it the next task of the deal.
func (s *Service) Meet(ctx context.Context, dealID string, in MeetingInput) (DealPage, error) {
	start, err := time.ParseInLocation("2006-01-02 15:04", in.On+" "+in.At, vn)
	if err != nil {
		return DealPage{}, apperr.Validation.WithMessage("Ngày giờ chưa đúng.")
	}
	a, err := s.writer(ctx)
	if err != nil {
		return DealPage{}, err
	}
	d, err := s.dealByID(ctx, s.db, a, dealID)
	if err != nil {
		return DealPage{}, err
	}
	if err := s.cal.Book(ctx, in.Title+", "+d.Customer, in.Location, start, start.Add(time.Duration(in.Minutes)*time.Minute)); err != nil {
		return DealPage{}, err
	}
	return s.touch(ctx, dealID, func(tx pgx.Tx, a Access, _ Deal) error {
		if err := insertTask(ctx, tx, dealID, TaskInput{Title: in.Title, DueOn: in.On, DueTime: in.At}, &a.UserID); err != nil {
			return err
		}
		// The calendar already reminds them; one reminder is enough.
		if _, err := tx.Exec(ctx, `UPDATE crm_tasks SET reminded_at=now() WHERE deal_id=$1 AND created_by=$2 AND due_on=$3::date AND title=$4 AND reminded_at IS NULL`,
			dealID, a.UserID, in.On, in.Title); err != nil {
			return err
		}
		return record(ctx, tx, dealID, "event", "Đặt lịch hẹn: "+in.Title+", "+in.At+" "+dmy(in.On))
	})
}

// HandTasks gives today's and overdue tasks of one person to another, for a day off. The customers
// stay with their owner.
func (s *Service) HandTasks(ctx context.Context, from, to string) (int, error) {
	a, err := s.writer(ctx)
	if err != nil {
		return 0, err
	}
	if !a.leads() || !a.canEdit(&from) {
		return 0, apperr.Forbidden.WithMessage("Chỉ giao lại được việc của người trong nhóm mình.")
	}
	target, err := s.newOwner(ctx, a, to)
	if err != nil {
		return 0, err
	}
	if target == nil || *target == from {
		return 0, apperr.Validation.WithMessage("Hãy chọn người khác để nhận việc.")
	}
	tid := reqctx.TenantID(ctx)
	name, owner := s.name(ctx, *target), s.name(ctx, from)
	var deals []string
	err = s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		deals, err = collect(ctx, tx, `UPDATE crm_tasks t SET assignee_id=$3, reminded_at=NULL FROM crm_deals d JOIN crm_customers c ON c.id=d.customer_id
			WHERE d.id=t.deal_id AND c.deleted_at IS NULL AND t.tenant_id=$1 AND t.assignee_id=$2 AND t.done_at IS NULL AND t.due_on <= $4::date RETURNING t.deal_id`,
			func(r pgx.Rows, v *string) error { return r.Scan(v) }, tid, from, *target, s.today())
		if err != nil {
			return err
		}
		for _, d := range deals {
			if err := record(ctx, tx, d, "event", "Giao việc hôm nay của "+owner+" cho "+name); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil || len(deals) == 0 {
		return 0, err
	}
	s.tell(ctx, tid, *target, "crm.hand:"+id.New(), "crm.assigned", fmt.Sprintf("Bạn nhận %d việc của %s", len(deals), owner),
		"Chỉ các việc tới hạn, khách vẫn do "+owner+" phụ trách.", deals[0], false)
	return len(deals), nil
}

// ── telling people ────────────────────────────────────────────────────────

func (s *Service) name(ctx context.Context, userID string) string {
	var n string
	_ = s.db.QueryRow(ctx, `SELECT display_name FROM users WHERE id=$1`, userID).Scan(&n)
	return n
}

func short(s string) string {
	if r := []rune(s); len(r) > 140 {
		return string(r[:140]) + "…"
	}
	return s
}

// tell writes one bell entry; quiet keeps it off the phone's lock screen. It never fails the change.
func (s *Service) tell(ctx context.Context, tid, userID, key, typ, title, body, dealID string, quiet bool) {
	if s.notify == nil {
		return
	}
	if err := s.notify.Notify(ctx, tid, []string{userID}, key, typ, title, body, dealID, quiet); err != nil {
		slog.ErrorContext(ctx, "crm: notify", "type", typ, "err", err)
	}
}

func (s *Service) tellAssigned(ctx context.Context, owner *string, n int, dealID string) {
	me := reqctx.UserID(ctx)
	if owner == nil || *owner == me || n == 0 {
		return
	}
	s.tell(ctx, reqctx.TenantID(ctx), *owner, "crm.assigned:"+id.New(), "crm.assigned",
		fmt.Sprintf("%s giao cho bạn %d khách", s.name(ctx, me), n), "Mở để xem việc tiếp theo.", dealID, false)
}

// tellWon lets the people who answer for the seller (their lead, administrators) know about a closed
// deal. One note per deal and day, so undoing and closing again does not ring twice.
func (s *Service) tellWon(ctx context.Context, d Deal) {
	tid, me := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	p, err := s.policy(ctx, tid)
	if err != nil {
		return
	}
	ids, err := s.members(ctx, tid)
	if err != nil {
		slog.ErrorContext(ctx, "crm: who to tell about a won deal", "err", err)
		return
	}
	for _, uid := range ids {
		if uid == me {
			continue
		}
		if a, err := s.accessOf(ctx, tid, uid, p); err != nil || !a.leads() || !a.canEdit(d.OwnerID) {
			continue
		}
		s.tell(ctx, tid, uid, "crm.won:"+d.ID+":"+s.today(), "crm.won",
			fmt.Sprintf("%s vừa chốt %s", d.OwnerName, d.Customer), "Thêm "+millions(d.Value)+" vào doanh số tháng này.", d.ID, false)
	}
}

// millions writes 150000000 as "150 triệu" and 1500000 as "1,5 triệu"; smaller sums stay in đồng.
func millions(v int64) string {
	if v < 1_000_000 {
		return fmt.Sprintf("%d đồng", v)
	}
	if tenth := v % 1_000_000 / 100_000; tenth != 0 {
		return fmt.Sprintf("%d,%d triệu", v/1_000_000, tenth)
	}
	return fmt.Sprintf("%d triệu", v/1_000_000)
}

// Run reminds people of their tasks and empties the trash, until ctx ends.
func (s *Service) Run(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.Remind(ctx, s.now())
			if _, err := s.db.Exec(ctx, `DELETE FROM crm_customers WHERE deleted_at < now() - make_interval(days => $1)`, trashDays); err != nil {
				slog.ErrorContext(ctx, "crm: empty trash", "err", err)
			}
		}
	}
}

// Remind sends each due task once: 30 minutes ahead when it has a time, otherwise at the
// workspace's reminder hour. Marking and reading are one statement, so replicas never double up.
func (s *Service) Remind(ctx context.Context, now time.Time) {
	type due struct{ tid, deal, task, who, title, customer, on, at string }
	list, err := collect(ctx, s.db, `
		UPDATE crm_tasks t SET reminded_at = now()
		FROM crm_deals d JOIN crm_customers c ON c.id = d.customer_id
		LEFT JOIN tenant_settings ts ON ts.tenant_id = d.tenant_id
		WHERE d.id = t.deal_id AND c.deleted_at IS NULL AND t.done_at IS NULL AND t.reminded_at IS NULL AND t.assignee_id IS NOT NULL
		  AND t.due_on <= $1::date
		  AND COALESCE((ts.products->>'crm')::boolean, true)
		  AND (t.due_on < $1::date
		       OR CASE WHEN t.due_time IS NULL THEN COALESCE((ts.crm->>'remind_hour')::int, 8) <= $2::int
		               ELSE t.due_time - interval '30 minutes' <= $3::time OR t.due_time < '00:30' END)
		RETURNING t.tenant_id, t.deal_id, t.id, t.assignee_id, t.title, c.name, t.due_on::text, COALESCE(to_char(t.due_time, 'HH24:MI'), '')`,
		func(r pgx.Rows, x *due) error {
			return r.Scan(&x.tid, &x.deal, &x.task, &x.who, &x.title, &x.customer, &x.on, &x.at)
		},
		now.In(vn).Format("2006-01-02"), now.In(vn).Hour(), now.In(vn).Format("15:04"))
	if err != nil {
		slog.ErrorContext(ctx, "crm: reminders", "err", err)
		return
	}
	for _, x := range list {
		when := "Hôm nay"
		switch {
		case x.on < now.In(vn).Format("2006-01-02"):
			when = "Quá hạn từ " + dmy(x.on)
		case x.at != "":
			when = "Lúc " + x.at
		}
		s.tell(ctx, x.tid, x.who, "crm.due:"+x.task+":"+x.who, "crm.task_due", x.customer+": "+x.title, when, x.deal, false)
	}
}

// HoldsCustomers blocks removing or suspending someone who still looks after customers.
func (s *Service) HoldsCustomers(ctx context.Context, userID string) error {
	var n int
	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM crm_customers WHERE tenant_id=$1 AND owner_id=$2 AND deleted_at IS NULL`,
		reqctx.TenantID(ctx), userID).Scan(&n); err != nil {
		return apperr.Internal.WithCause(err)
	}
	if n > 0 {
		return apperr.New(409, "HAS_CUSTOMERS", fmt.Sprintf("Người này đang phụ trách %d khách. Hãy vào Khách hàng, giao lại cho người khác rồi khóa.", n))
	}
	return nil
}
