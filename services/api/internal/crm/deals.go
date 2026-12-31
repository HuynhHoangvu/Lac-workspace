package crm

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/pglock"
	"github.com/lark-platform/api/shared/reqctx"
)

type Task struct {
	ID         string  `json:"id"`
	DealID     string  `json:"deal_id"`
	Title      string  `json:"title"`
	AssigneeID *string `json:"assignee_id"`
	DueOn      string  `json:"due_on"`   // YYYY-MM-DD
	DueTime    string  `json:"due_time"` // HH:MM or ""
}

// Deal is one card: the deal together with what the board needs to know about its customer.
type Deal struct {
	ID            string     `json:"id"`
	CustomerID    string     `json:"customer_id"`
	Customer      string     `json:"customer"`
	Phone         string     `json:"phone"`
	Contact       string     `json:"contact"`
	Title         string     `json:"title"`
	StageID       string     `json:"stage_id"`
	Value         int64      `json:"value"`
	OwnerID       *string    `json:"owner_id"`
	OwnerName     string     `json:"owner_name"`
	ExpectedClose string     `json:"expected_close"`
	Version       int        `json:"version"`
	IdleDays      int        `json:"idle_days"`
	StageDays     int        `json:"stage_days"`
	WonAt         *time.Time `json:"won_at"`
	LostAt        *time.Time `json:"lost_at"`
	LostReason    string     `json:"lost_reason"`
	LastNote      string     `json:"last_note"`
	CreatedAt     time.Time  `json:"created_at"`
	Next          *Task      `json:"next"`
	CanEdit       bool       `json:"can_edit"`

	customerOwner *string
}

// dealSelect lists deals d of customers c that the caller may see ($1..$5, see Access.args).
const dealSelect = `
	SELECT d.id, d.customer_id, c.name, c.phone, COALESCE(k.name, ''), d.title, d.stage_id, d.value, d.owner_id,
	       COALESCE(u.display_name, ''), COALESCE(d.expected_close::text, ''), d.version,
	       GREATEST(0, floor(extract(epoch FROM now() - d.last_activity_at) / 86400))::int,
	       GREATEST(0, floor(extract(epoch FROM now() - d.stage_since) / 86400))::int,
	       d.won_at, d.lost_at, d.lost_reason, COALESCE(n.body, ''), d.created_at, c.owner_id,
	       t.id, t.title, t.assignee_id, t.due_on::text, COALESCE(to_char(t.due_time, 'HH24:MI'), '')
	FROM crm_deals d
	JOIN crm_customers c ON c.id = d.customer_id
	LEFT JOIN users u ON u.id = d.owner_id
	LEFT JOIN LATERAL (SELECT name FROM crm_contacts WHERE customer_id = c.id ORDER BY created_at LIMIT 1) k ON true
	LEFT JOIN LATERAL (SELECT left(body, 200) AS body FROM record_activities
		WHERE tenant_id = d.tenant_id AND record_type = 'crm_deal' AND record_id = d.id AND kind IN ('note', 'call')
		ORDER BY created_at DESC LIMIT 1) n ON true
	LEFT JOIN LATERAL (SELECT id, title, assignee_id, due_on, due_time FROM crm_tasks
		WHERE deal_id = d.id AND done_at IS NULL ORDER BY due_on, due_time NULLS LAST, created_at LIMIT 1) t ON true
	WHERE ` + visible

func (s *Service) queryDeals(ctx context.Context, q pglock.DB, a Access, where string, more ...any) ([]Deal, error) {
	rows, err := q.Query(ctx, dealSelect+where, a.args(reqctx.TenantID(ctx), more...)...)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	defer rows.Close()
	out := []Deal{}
	for rows.Next() {
		var d Deal
		var tid, title, due, at *string
		var t Task
		if err := rows.Scan(&d.ID, &d.CustomerID, &d.Customer, &d.Phone, &d.Contact, &d.Title, &d.StageID, &d.Value, &d.OwnerID,
			&d.OwnerName, &d.ExpectedClose, &d.Version, &d.IdleDays, &d.StageDays, &d.WonAt, &d.LostAt, &d.LostReason, &d.LastNote,
			&d.CreatedAt, &d.customerOwner, &tid, &title, &t.AssigneeID, &due, &at); err != nil {
			return nil, apperr.Internal.WithCause(err)
		}
		if tid != nil {
			t.ID, t.DealID, t.Title, t.DueOn, t.DueTime = *tid, d.ID, *title, *due, *at
			d.Next = &t
		}
		if a.MaskPhone && d.Phone != "" {
			d.Phone = maskPhone(d.Phone)
		}
		d.CanEdit = a.Sells() && a.canEdit(d.customerOwner)
		out = append(out, d)
	}
	if err := rows.Err(); err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	return out, nil
}

func (s *Service) dealByID(ctx context.Context, q pglock.DB, a Access, dealID string) (Deal, error) {
	ds, err := s.queryDeals(ctx, q, a, ` AND d.id = $6`, dealID)
	if err != nil {
		return Deal{}, err
	}
	if len(ds) == 0 {
		return Deal{}, apperr.NotFound
	}
	return ds[0], nil
}

// Board returns every open deal and the ones won this month, in column order.
func (s *Service) Board(ctx context.Context) ([]Deal, error) {
	a, err := s.reader(ctx)
	if err != nil {
		return nil, err
	}
	from, _ := monthRange(s.now().In(vn).Format("2006-01"))
	// shortcut: the board loads at most 3000 cards at once, page the columns when a company needs more.
	return s.queryDeals(ctx, s.db, a, ` AND d.lost_at IS NULL AND (d.won_at IS NULL OR d.won_at >= $6)
		ORDER BY d.position, d.id LIMIT 3000`, from)
}

// Due lists the open deals whose next step is the caller's and falls today or earlier.
func (s *Service) Due(ctx context.Context) ([]Deal, error) {
	a, err := s.reader(ctx)
	if err != nil {
		return nil, err
	}
	return s.queryDeals(ctx, s.db, a, ` AND d.lost_at IS NULL AND d.won_at IS NULL AND t.due_on <= $6::text::date
		AND COALESCE(t.assignee_id, d.owner_id) = $7 ORDER BY t.due_on, t.due_time NULLS LAST, d.id`, s.today(), reqctx.UserID(ctx))
}

func monthRange(month string) (from, to time.Time) {
	from, err := time.ParseInLocation("2006-01", month, vn)
	if err != nil {
		now := time.Now().In(vn)
		from = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, vn)
	}
	return from, from.AddDate(0, 1, 0)
}

// change runs fn in a transaction, then sends the events it recorded and refreshes open screens.
func (s *Service) change(ctx context.Context, fn func(tx pgx.Tx, emit func(typ, dealID string, data map[string]any) error) error) error {
	tid := reqctx.TenantID(ctx)
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var evs []events.Event
	emit := func(typ, dealID string, data map[string]any) error {
		e, err := s.bus.Enqueue(ctx, tx, events.Event{
			Type: typ, TenantID: tid, Actor: events.Actor{ID: reqctx.UserID(ctx), Kind: "user"},
			Resource: events.Resource{Type: "crm_deal", ID: dealID}, Payload: data,
		})
		evs = append(evs, e)
		return err
	}
	if err := fn(tx, emit); err != nil {
		return apperr.As(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return apperr.Internal.WithCause(err)
	}
	for _, e := range evs {
		s.bus.Dispatch(e)
	}
	s.changed(ctx, tid)
	return nil
}

// changed refreshes the CRM screens of everyone who can open them; the API decides what each sees.
func (s *Service) changed(ctx context.Context, tid string) {
	if s.live == nil {
		return
	}
	if people, err := s.members(ctx, tid); err == nil {
		s.live(ctx, tid, people, "crm")
	}
}

// members are the people who may have a use for the CRM: those with a role in it, and administrators.
func (s *Service) members(ctx context.Context, tid string) (people []string, err error) {
	err = s.db.QueryRow(ctx, `
		SELECT COALESCE(array_agg(m.user_id), '{}') FROM memberships m
		LEFT JOIN crm_roles r ON r.tenant_id = m.tenant_id AND r.user_id = m.user_id
		WHERE m.tenant_id = $1 AND m.status = 'active' AND (r.role IS NOT NULL OR m.role IN ('OWNER', 'ADMIN'))`, tid).Scan(&people)
	return people, err
}

// record writes one line of a deal's activity log. Anything a person did counts as activity.
func record(ctx context.Context, tx pgx.Tx, dealID, kind, body string) error {
	tid, uid := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO record_activities (id, tenant_id, record_type, record_id, actor_id, kind, body)
		VALUES ($1, $2, 'crm_deal', $3, $4, $5, $6)`, id.New(), tid, dealID, uid, kind, body); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE crm_deals SET last_activity_at = now() WHERE id = $1`, dealID)
	return err
}

// editable loads a deal for a change: locked, visible, inside the caller's edit scope, and still
// at the version the caller was looking at.
func (s *Service) editable(ctx context.Context, tx pgx.Tx, a Access, dealID string, version int) (Deal, error) {
	if _, err := tx.Exec(ctx, `SELECT 1 FROM crm_deals WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, reqctx.TenantID(ctx), dealID); err != nil {
		return Deal{}, err
	}
	d, err := s.dealByID(ctx, tx, a, dealID)
	if err != nil {
		return d, err
	}
	if !d.CanEdit {
		return d, errNotYours
	}
	if d.Version != version {
		return d, apperr.New(http.StatusConflict, "CONFLICT", "Người khác vừa thay đổi khách này. Đã tải bản mới, hãy thử lại.")
	}
	return d, nil
}

// ── creating ──────────────────────────────────────────────────────────────

type CustomerInput struct {
	Kind    string `json:"kind" validate:"omitempty,oneof=company person"`
	Name    string `json:"name" validate:"required,max=200"`
	Phone   string `json:"phone" validate:"max=40"`
	Email   string `json:"email" validate:"omitempty,email,max=200"`
	TaxCode string `json:"tax_code" validate:"max=20"`
	Address string `json:"address" validate:"max=300"`
	Source  string `json:"source" validate:"max=100"`
}

type NewCustomer struct {
	CustomerInput
	Contact string `json:"contact" validate:"max=200"`
	Value   int64  `json:"value" validate:"min=0,max=1000000000000000"`
	StageID string `json:"stage_id" validate:"max=64"`
	OwnerID string `json:"owner_id" validate:"max=64"` // "" is the caller, "none" leaves it for a lead to hand out
	Force   bool   `json:"force"`                      // create although the phone number is taken
}

func (in *CustomerInput) clean() error {
	in.Name = strings.TrimSpace(in.Name)
	in.Phone, in.Email = strings.TrimSpace(in.Phone), strings.TrimSpace(in.Email)
	if in.Name == "" {
		return apperr.Validation.WithMessage("Hãy nhập tên khách.")
	}
	if n := len(normPhone(in.Phone)); in.Phone != "" && (n < 8 || n > 15) {
		return apperr.Validation.WithMessage("Số điện thoại chưa đúng.").WithFields(map[string]any{"phone": "length"})
	}
	if in.Kind == "" {
		in.Kind = "company"
	}
	return nil
}

// newOwner resolves who will own something the caller creates or hands over.
func (s *Service) newOwner(ctx context.Context, a Access, ownerID string) (*string, error) {
	switch ownerID {
	case "", a.UserID:
		return &a.UserID, nil
	case "none":
		if !a.Unassigned {
			return nil, apperr.Forbidden
		}
		return nil, nil
	}
	if !a.leads() || !a.canEdit(&ownerID) {
		return nil, apperr.Forbidden.WithMessage("Bạn chỉ giao khách được cho người trong nhóm mình.")
	}
	to, err := s.accessOf(ctx, reqctx.TenantID(ctx), ownerID, a.Policy)
	if err != nil {
		return nil, err
	}
	if !to.Sells() {
		return nil, apperr.Validation.WithMessage("Người này chưa có vai trò bán hàng.")
	}
	return &ownerID, nil
}

// Duplicate is the customer already holding a phone number. Name and ids are filled only when the
// caller may open that customer; everyone learns who looks after it.
type Duplicate struct {
	Found     bool   `json:"found"`
	OwnerName string `json:"owner_name"`
	Name      string `json:"name,omitempty"`
	DealID    string `json:"deal_id,omitempty"`
}

func (s *Service) duplicate(ctx context.Context, q pglock.DB, a Access, phone string) (Duplicate, error) {
	n := normPhone(phone)
	if len(n) < 8 {
		return Duplicate{}, nil
	}
	tid := reqctx.TenantID(ctx)
	var customerID string
	dup := Duplicate{Found: true}
	err := q.QueryRow(ctx, `SELECT c.id, COALESCE(u.display_name, '') FROM crm_customers c LEFT JOIN users u ON u.id = c.owner_id
		WHERE c.tenant_id = $1 AND c.phone_norm = $2 AND c.deleted_at IS NULL ORDER BY c.created_at LIMIT 1`, tid, n).
		Scan(&customerID, &dup.OwnerName)
	if errors.Is(err, pgx.ErrNoRows) {
		return Duplicate{}, nil
	}
	if err != nil {
		return Duplicate{}, apperr.Internal.WithCause(err)
	}
	ds, err := s.queryDeals(ctx, q, a, ` AND c.id = $6 ORDER BY d.created_at DESC LIMIT 1`, customerID)
	if err != nil {
		return Duplicate{}, err
	}
	if len(ds) > 0 {
		dup.Name, dup.DealID = ds[0].Customer, ds[0].ID
	}
	return dup, nil
}

func (s *Service) CheckPhone(ctx context.Context, phone string) (Duplicate, error) {
	a, err := s.writer(ctx)
	if err != nil {
		return Duplicate{}, err
	}
	return s.duplicate(ctx, s.db, a, phone)
}

// CreateCustomer adds a customer with its first deal: a name and a phone number are enough.
func (s *Service) CreateCustomer(ctx context.Context, in NewCustomer) (Deal, error) {
	a, err := s.writer(ctx)
	if err != nil {
		return Deal{}, err
	}
	if err := in.clean(); err != nil {
		return Deal{}, err
	}
	owner, err := s.newOwner(ctx, a, in.OwnerID)
	if err != nil {
		return Deal{}, err
	}
	if _, err := s.Stages(ctx); err != nil { // seeds the starter stages of a new workspace
		return Deal{}, err
	}
	var dealID string
	err = s.change(ctx, func(tx pgx.Tx, emit func(string, string, map[string]any) error) error {
		dealID, err = s.insertCustomer(ctx, tx, a, in, owner, emit)
		return err
	})
	if err != nil {
		return Deal{}, err
	}
	s.tellAssigned(ctx, owner, 1, dealID)
	return s.dealByID(ctx, s.db, a, dealID)
}

func (s *Service) insertCustomer(ctx context.Context, tx pgx.Tx, a Access, in NewCustomer, owner *string, emit func(string, string, map[string]any) error) (string, error) {
	tid := reqctx.TenantID(ctx)
	if n := normPhone(in.Phone); n != "" && !in.Force {
		// Two people adding the same number at once: the second waits, then sees the first.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, "crm-phone:"+tid+":"+n); err != nil {
			return "", err
		}
		dup, err := s.duplicate(ctx, tx, a, in.Phone)
		if err != nil {
			return "", err
		}
		if dup.Found {
			return "", apperr.New(http.StatusConflict, "DUPLICATE_PHONE", "Số điện thoại này đã có trong danh sách khách.").
				WithFields(map[string]any{"owner_name": dup.OwnerName, "name": dup.Name, "deal_id": dup.DealID})
		}
	}
	customerID := id.New()
	if _, err := tx.Exec(ctx, `INSERT INTO crm_customers
		(id, tenant_id, kind, name, phone, phone_norm, email, tax_code, address, source, owner_id, created_by)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
		customerID, tid, in.Kind, in.Name, in.Phone, normPhone(in.Phone), in.Email, in.TaxCode, in.Address, in.Source, owner, a.UserID); err != nil {
		return "", err
	}
	if c := strings.TrimSpace(in.Contact); c != "" {
		if _, err := tx.Exec(ctx, `INSERT INTO crm_contacts (id, tenant_id, customer_id, name, phone) VALUES ($1,$2,$3,$4,$5)`,
			id.New(), tid, customerID, c, in.Phone); err != nil {
			return "", err
		}
	}
	return s.insertDeal(ctx, tx, customerID, "", in.StageID, in.Value, owner, emit)
}

func (s *Service) insertDeal(ctx context.Context, tx pgx.Tx, customerID, title, stageID string, value int64, owner *string, emit func(string, string, map[string]any) error) (string, error) {
	tid := reqctx.TenantID(ctx)
	st, err := pickStage(ctx, tx, tid, stageID)
	if err != nil {
		return "", err
	}
	if st.Kind == "won" {
		return "", apperr.Validation.WithMessage("Cơ hội mới phải bắt đầu ở một giai đoạn đang làm.")
	}
	dealID := id.New()
	if _, err := tx.Exec(ctx, `INSERT INTO crm_deals (id, tenant_id, customer_id, stage_id, title, value, owner_id, created_by, position)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8, COALESCE((SELECT min(position) FROM crm_deals WHERE tenant_id = $2 AND stage_id = $4), 0) - 1)`,
		dealID, tid, customerID, st.ID, strings.TrimSpace(title), value, owner, reqctx.UserID(ctx)); err != nil {
		return "", err
	}
	if err := record(ctx, tx, dealID, "event", "Tạo cơ hội ở "+st.Name); err != nil {
		return "", err
	}
	return dealID, emit("deal.created", dealID, map[string]any{"deal_id": dealID, "stage": st.Name, "value": value})
}

// AddDeal opens another deal for a customer the company already knows.
func (s *Service) AddDeal(ctx context.Context, customerID, title string, value int64) (Deal, error) {
	a, err := s.writer(ctx)
	if err != nil {
		return Deal{}, err
	}
	c, err := s.customer(ctx, s.db, a, customerID)
	if err != nil {
		return Deal{}, err
	}
	if !a.canEdit(c.OwnerID) {
		return Deal{}, errNotYours
	}
	var dealID string
	err = s.change(ctx, func(tx pgx.Tx, emit func(string, string, map[string]any) error) error {
		dealID, err = s.insertDeal(ctx, tx, customerID, title, "", value, c.OwnerID, emit)
		return err
	})
	if err != nil {
		return Deal{}, err
	}
	return s.dealByID(ctx, s.db, a, dealID)
}

// ── changing ──────────────────────────────────────────────────────────────

type DealPatch struct {
	Version       int     `json:"version" validate:"required"`
	Title         *string `json:"title" validate:"omitempty,max=200"`
	Value         *int64  `json:"value" validate:"omitempty,min=0,max=1000000000000000"`
	ExpectedClose *string `json:"expected_close" validate:"omitempty,max=10"` // "" clears it
}

func (s *Service) UpdateDeal(ctx context.Context, dealID string, in DealPatch) (Deal, error) {
	return s.edit(ctx, dealID, in.Version, func(tx pgx.Tx, _ Access, d Deal, _ func(string, string, map[string]any) error) error {
		said := []string{}
		if in.Title != nil {
			d.Title = strings.TrimSpace(*in.Title)
		}
		if in.Value != nil && *in.Value != d.Value {
			said = append(said, fmt.Sprintf("Giá trị đổi từ %s thành %s", dong(d.Value), dong(*in.Value)))
			d.Value = *in.Value
		}
		if in.ExpectedClose != nil && *in.ExpectedClose != d.ExpectedClose {
			if *in.ExpectedClose != "" {
				if err := checkDate(*in.ExpectedClose); err != nil {
					return err
				}
				said = append(said, "Dự kiến chốt "+dmy(*in.ExpectedClose))
			}
			d.ExpectedClose = *in.ExpectedClose
		}
		if _, err := tx.Exec(ctx, `UPDATE crm_deals SET title = $2, value = $3, expected_close = NULLIF($4, '')::date, version = version + 1 WHERE id = $1`,
			d.ID, d.Title, d.Value, d.ExpectedClose); err != nil {
			return err
		}
		for _, line := range said {
			if err := record(ctx, tx, d.ID, "event", line); err != nil {
				return err
			}
		}
		return nil
	})
}

// edit is the frame of every change to one deal.
func (s *Service) edit(ctx context.Context, dealID string, version int, fn func(tx pgx.Tx, a Access, d Deal, emit func(string, string, map[string]any) error) error) (Deal, error) {
	a, err := s.writer(ctx)
	if err != nil {
		return Deal{}, err
	}
	err = s.change(ctx, func(tx pgx.Tx, emit func(string, string, map[string]any) error) error {
		d, err := s.editable(ctx, tx, a, dealID, version)
		if err != nil {
			return err
		}
		return fn(tx, a, d, emit)
	})
	if err != nil {
		return Deal{}, err
	}
	return s.dealByID(ctx, s.db, a, dealID)
}

type MoveInput struct {
	Version  int    `json:"version" validate:"required"`
	StageID  string `json:"stage_id" validate:"required,max=64"`
	BeforeID string `json:"before_id" validate:"max=64"` // the card it lands above; "" puts it last
	Top      bool   `json:"top"`                         // put it first, whatever before_id says
}

// Move puts a deal in a stage at a place in the column.
func (s *Service) Move(ctx context.Context, dealID string, in MoveInput) (Deal, error) {
	won := false
	d, err := s.edit(ctx, dealID, in.Version, func(tx pgx.Tx, a Access, d Deal, emit func(string, string, map[string]any) error) error {
		if d.LostAt != nil {
			return apperr.Conflict.WithMessage("Cơ hội này đã đóng. Hãy mở lại trước khi chuyển.")
		}
		tid := reqctx.TenantID(ctx)
		// One move at a time per column, so two cards never get the same place.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, "crm-col:"+in.StageID); err != nil {
			return err
		}
		to, err := pickStage(ctx, tx, tid, in.StageID)
		if err != nil {
			return err
		}
		from, err := pickStage(ctx, tx, tid, d.StageID)
		if err != nil {
			return err
		}
		if a.Policy.RequireNext && to.ID != from.ID && to.Kind == "open" && d.Next == nil {
			return apperr.Validation.WithMessage("Hãy đặt việc tiếp theo trước khi chuyển giai đoạn.").WithFields(map[string]any{"next": "required"})
		}
		pos, err := place(ctx, tx, tid, to.ID, d.ID, in)
		if err != nil {
			return err
		}
		if to.ID == from.ID {
			_, err := tx.Exec(ctx, `UPDATE crm_deals SET position = $2, version = version + 1 WHERE id = $1`, d.ID, pos)
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE crm_deals SET stage_id = $2, position = $3, stage_since = now(), version = version + 1,
			won_at = CASE WHEN $4 THEN now() END,
			owner_id = CASE WHEN $4 THEN COALESCE(owner_id, $5) ELSE COALESCE($6, owner_id, $5) END WHERE id = $1`,
			d.ID, to.ID, pos, to.Kind == "won", a.UserID, d.customerOwner); err != nil {
			return err
		}
		if d.customerOwner == nil { // whoever moves an unassigned customer takes it
			if _, err := tx.Exec(ctx, `UPDATE crm_customers SET owner_id = $2, version = version + 1 WHERE id = $1`, d.CustomerID, a.UserID); err != nil {
				return err
			}
		}
		if err := record(ctx, tx, d.ID, "event", "Chuyển từ "+from.Name+" sang "+to.Name); err != nil {
			return err
		}
		data := map[string]any{"deal_id": d.ID, "customer": d.Customer, "from": from.Name, "to": to.Name, "value": d.Value, "owner": d.OwnerName}
		if err := emit("deal.stage_changed", d.ID, data); err != nil {
			return err
		}
		if to.Kind == "won" {
			won = true
			return emit("deal.won", d.ID, data)
		}
		return nil
	})
	if err == nil && won {
		s.tellWon(ctx, d)
	}
	return d, err
}

// place is the position above BeforeID, first, or last in the column.
func place(ctx context.Context, tx pgx.Tx, tid, stageID, dealID string, in MoveInput) (float64, error) {
	var lo, hi *float64
	switch {
	case in.Top:
		err := tx.QueryRow(ctx, `SELECT min(position) FROM crm_deals WHERE tenant_id = $1 AND stage_id = $2 AND id <> $3`, tid, stageID, dealID).Scan(&hi)
		if err != nil || hi == nil {
			return 0, err
		}
		return *hi - 1, nil
	case in.BeforeID != "":
		err := tx.QueryRow(ctx, `SELECT position FROM crm_deals WHERE tenant_id = $1 AND stage_id = $2 AND id = $3`, tid, stageID, in.BeforeID).Scan(&hi)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return 0, err
		}
	}
	if hi == nil { // last; also when the card it should sit above has moved away meanwhile
		err := tx.QueryRow(ctx, `SELECT max(position) FROM crm_deals WHERE tenant_id = $1 AND stage_id = $2 AND id <> $3`, tid, stageID, dealID).Scan(&lo)
		if err != nil || lo == nil {
			return 0, err
		}
		return *lo + 1, nil
	}
	if err := tx.QueryRow(ctx, `SELECT max(position) FROM crm_deals WHERE tenant_id = $1 AND stage_id = $2 AND id <> $3 AND position < $4`,
		tid, stageID, dealID, *hi).Scan(&lo); err != nil {
		return 0, err
	}
	if lo == nil {
		return *hi - 1, nil
	}
	if *hi-*lo > 1e-6 {
		return (*hi + *lo) / 2, nil
	}
	// The gap is used up after many moves to one spot: spread the column out and measure again.
	if _, err := tx.Exec(ctx, `UPDATE crm_deals d SET position = r.n FROM (
		SELECT id, row_number() OVER (ORDER BY position, id) AS n FROM crm_deals WHERE tenant_id = $1 AND stage_id = $2) r
		WHERE d.id = r.id`, tid, stageID); err != nil {
		return 0, err
	}
	return place(ctx, tx, tid, stageID, dealID, in)
}

// LostReasons are the choices of "why did the customer not buy".
var LostReasons = []string{"Giá cao", "Chọn bên khác", "Hoãn mua", "Không liên lạc được", "Lý do khác"}

type LoseInput struct {
	Version  int    `json:"version" validate:"required"`
	Reason   string `json:"reason" validate:"required,max=100"`
	FollowUp string `json:"follow_up" validate:"max=10"` // date to contact them again, or ""
}

func (s *Service) Lose(ctx context.Context, dealID string, in LoseInput) (Deal, error) {
	return s.edit(ctx, dealID, in.Version, func(tx pgx.Tx, _ Access, d Deal, emit func(string, string, map[string]any) error) error {
		if !slices.Contains(LostReasons, in.Reason) {
			return apperr.Validation.WithMessage("Hãy chọn một lý do.")
		}
		if d.LostAt != nil {
			return nil
		}
		if _, err := tx.Exec(ctx, `UPDATE crm_deals SET lost_at = now(), won_at = NULL, lost_reason = $2, version = version + 1 WHERE id = $1`, d.ID, in.Reason); err != nil {
			return err
		}
		// What was planned for this deal no longer applies.
		if _, err := tx.Exec(ctx, `UPDATE crm_tasks SET done_at = now() WHERE deal_id = $1 AND done_at IS NULL`, d.ID); err != nil {
			return err
		}
		if in.FollowUp != "" {
			if err := checkDate(in.FollowUp); err != nil {
				return err
			}
			if err := insertTask(ctx, tx, d.ID, TaskInput{Title: "Liên hệ lại, lần trước: " + in.Reason, DueOn: in.FollowUp}, d.customerOwner); err != nil {
				return err
			}
		}
		if err := record(ctx, tx, d.ID, "event", "Khách không mua: "+in.Reason); err != nil {
			return err
		}
		return emit("deal.lost", d.ID, map[string]any{"deal_id": d.ID, "customer": d.Customer, "reason": in.Reason, "value": d.Value, "owner": d.OwnerName})
	})
}

// Reopen brings a lost deal back to the stage it was in (the first one, if that was "won").
func (s *Service) Reopen(ctx context.Context, dealID string, version int) (Deal, error) {
	return s.edit(ctx, dealID, version, func(tx pgx.Tx, _ Access, d Deal, _ func(string, string, map[string]any) error) error {
		if d.LostAt == nil {
			return nil
		}
		st, err := pickStage(ctx, tx, reqctx.TenantID(ctx), d.StageID)
		if err == nil && st.Kind == "won" {
			st, err = pickStage(ctx, tx, reqctx.TenantID(ctx), "")
		}
		if err != nil {
			return err
		}
		// "Undo" right after closing also takes back what closing did to the plans: both carry the
		// closing time, as they were written in the same transaction.
		if time.Since(*d.LostAt) < 10*time.Minute {
			if _, err := tx.Exec(ctx, `DELETE FROM crm_tasks t USING crm_deals d WHERE d.id = $1 AND t.deal_id = d.id AND t.created_at = d.lost_at AND t.done_at IS NULL`, d.ID); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `UPDATE crm_tasks t SET done_at = NULL FROM crm_deals d WHERE d.id = $1 AND t.deal_id = d.id AND t.done_at = d.lost_at`, d.ID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE crm_deals SET lost_at = NULL, lost_reason = '', stage_id = $2, stage_since = now(),
			owner_id = $3, version = version + 1 WHERE id = $1`, d.ID, st.ID, d.customerOwner); err != nil {
			return err
		}
		return record(ctx, tx, d.ID, "event", "Mở lại cơ hội")
	})
}

func checkDate(d string) error {
	if _, err := time.Parse("2006-01-02", d); err != nil {
		return apperr.Validation.WithMessage("Ngày chưa đúng.")
	}
	return nil
}

func dmy(d string) string {
	t, err := time.Parse("2006-01-02", d)
	if err != nil {
		return d
	}
	return t.Format("02/01/2006")
}

// dong writes 45000000 as "45.000.000 đ".
func dong(v int64) string {
	s := fmt.Sprint(v)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "." + s[i:]
	}
	return s + " đ"
}
