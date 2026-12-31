package crm

import (
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/pglock"
	"github.com/lark-platform/api/shared/reqctx"
)

type Customer struct {
	ID        string    `json:"id"`
	Kind      string    `json:"kind"`
	Name      string    `json:"name"`
	Phone     string    `json:"phone"`
	Email     string    `json:"email"`
	TaxCode   string    `json:"tax_code"`
	Address   string    `json:"address"`
	Source    string    `json:"source"`
	OwnerID   *string   `json:"owner_id"`
	OwnerName string    `json:"owner_name"`
	Version   int       `json:"version"`
	CreatedAt time.Time `json:"created_at"`
	CanEdit   bool      `json:"can_edit"`
}

type Contact struct {
	ID    string `json:"id"`
	Name  string `json:"name" validate:"required,max=200"`
	Title string `json:"title" validate:"max=100"`
	Phone string `json:"phone" validate:"max=40"`
	Email string `json:"email" validate:"omitempty,email,max=200"`
}

type Activity struct {
	ID        string    `json:"id"`
	ActorID   *string   `json:"actor_id"`
	ActorName string    `json:"actor_name"`
	Kind      string    `json:"kind"`
	Body      string    `json:"body"`
	FileID    *string   `json:"file_id"`
	CreatedAt time.Time `json:"created_at"`
}

// DealPage is everything the page of one deal shows.
type DealPage struct {
	Deal       Deal       `json:"deal"`
	Customer   Customer   `json:"customer"`
	Contacts   []Contact  `json:"contacts"`
	Tasks      []Task     `json:"tasks"`
	Others     []Deal     `json:"others"` // the customer's other deals, newest first
	Activities []Activity `json:"activities"`
}

func (s *Service) customer(ctx context.Context, q pglock.DB, a Access, customerID string) (Customer, error) {
	var c Customer
	err := q.QueryRow(ctx, `SELECT c.id, c.kind, c.name, c.phone, c.email, c.tax_code, c.address, c.source, c.owner_id,
		COALESCE(u.display_name, ''), c.version, c.created_at
		FROM crm_customers c LEFT JOIN users u ON u.id = c.owner_id WHERE `+visible+` AND c.id = $6`,
		a.args(reqctx.TenantID(ctx), customerID)...).
		Scan(&c.ID, &c.Kind, &c.Name, &c.Phone, &c.Email, &c.TaxCode, &c.Address, &c.Source, &c.OwnerID, &c.OwnerName, &c.Version, &c.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return c, apperr.NotFound
	}
	if err != nil {
		return c, apperr.Internal.WithCause(err)
	}
	if a.MaskPhone && c.Phone != "" {
		c.Phone = maskPhone(c.Phone)
	}
	c.CanEdit = a.Sells() && a.canEdit(c.OwnerID)
	return c, nil
}

func (s *Service) DealPage(ctx context.Context, dealID string) (DealPage, error) {
	var p DealPage
	a, err := s.reader(ctx)
	if err != nil {
		return p, err
	}
	if p.Deal, err = s.dealByID(ctx, s.db, a, dealID); err != nil {
		return p, err
	}
	if p.Customer, err = s.customer(ctx, s.db, a, p.Deal.CustomerID); err != nil {
		return p, err
	}
	if p.Others, err = s.queryDeals(ctx, s.db, a, ` AND d.customer_id = $6 AND d.id <> $7 ORDER BY d.created_at DESC LIMIT 20`, p.Deal.CustomerID, dealID); err != nil {
		return p, err
	}
	tid := reqctx.TenantID(ctx)
	if p.Contacts, err = collect(ctx, s.db, `SELECT id, name, title, phone, email FROM crm_contacts WHERE tenant_id = $1 AND customer_id = $2 ORDER BY created_at`,
		func(r pgx.Rows, c *Contact) error { return r.Scan(&c.ID, &c.Name, &c.Title, &c.Phone, &c.Email) }, tid, p.Deal.CustomerID); err != nil {
		return p, err
	}
	if a.MaskPhone {
		for i := range p.Contacts {
			if p.Contacts[i].Phone != "" {
				p.Contacts[i].Phone = maskPhone(p.Contacts[i].Phone)
			}
		}
	}
	if p.Tasks, err = collect(ctx, s.db, `SELECT id, deal_id, title, assignee_id, due_on::text, COALESCE(to_char(due_time, 'HH24:MI'), '')
		FROM crm_tasks WHERE tenant_id = $1 AND deal_id = $2 AND done_at IS NULL ORDER BY due_on, due_time NULLS LAST, created_at`, scanTask, tid, dealID); err != nil {
		return p, err
	}
	p.Activities, err = collect(ctx, s.db, `SELECT r.id, r.actor_id, COALESCE(u.display_name, ''), r.kind, r.body, r.file_id, r.created_at
		FROM record_activities r LEFT JOIN users u ON u.id = r.actor_id
		WHERE r.tenant_id = $1 AND r.record_type = 'crm_deal' AND r.record_id = $2 ORDER BY r.created_at DESC, r.id DESC LIMIT 200`,
		func(r pgx.Rows, x *Activity) error {
			return r.Scan(&x.ID, &x.ActorID, &x.ActorName, &x.Kind, &x.Body, &x.FileID, &x.CreatedAt)
		}, tid, dealID)
	return p, err
}

// collect runs a query and scans every row; the slice is never nil, so JSON gets [] and not null.
func collect[T any](ctx context.Context, q pglock.DB, sql string, scan func(pgx.Rows, *T) error, args ...any) ([]T, error) {
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		var v T
		if err := scan(rows, &v); err != nil {
			return nil, apperr.Internal.WithCause(err)
		}
		out = append(out, v)
	}
	if err := rows.Err(); err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	return out, nil
}

// ── search ────────────────────────────────────────────────────────────────

const (
	accented = "àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ"
	plain    = "aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd"
)

// Search finds customers by name (accents ignored) or by any part of the phone number.
func (s *Service) Search(ctx context.Context, term string) ([]Deal, error) {
	a, err := s.reader(ctx)
	if err != nil {
		return nil, err
	}
	term = strings.TrimSpace(term)
	if len([]rune(term)) < 2 {
		return []Deal{}, nil
	}
	esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	num := normPhone(term)
	if len(num) < 3 || a.MaskPhone { // a viewer must not find out hidden digits by searching for them
		num = "none"
	}
	return s.queryDeals(ctx, s.db, a, ` AND (translate(lower(c.name), $6, $7) LIKE '%' || translate(lower($8), $6, $7) || '%' OR c.phone_norm LIKE '%' || $9 || '%')
		AND d.id = (SELECT id FROM crm_deals WHERE customer_id = c.id ORDER BY (won_at IS NULL AND lost_at IS NULL) DESC, created_at DESC LIMIT 1)
		ORDER BY c.name LIMIT 20`, accented, plain, esc.Replace(term), num)
}

// ── editing a customer ────────────────────────────────────────────────────

type CustomerPatch struct {
	CustomerInput
	Version int `json:"version" validate:"required"`
}

func (s *Service) UpdateCustomer(ctx context.Context, customerID string, in CustomerPatch) (Customer, error) {
	a, err := s.writer(ctx)
	if err != nil {
		return Customer{}, err
	}
	if err := in.clean(); err != nil {
		return Customer{}, err
	}
	c, err := s.customer(ctx, s.db, a, customerID)
	if err != nil {
		return c, err
	}
	if !c.CanEdit {
		return c, errNotYours
	}
	err = s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		tag, err := tx.Exec(ctx, `UPDATE crm_customers SET kind=$3, name=$4, phone=$5, phone_norm=$6, email=$7, tax_code=$8, address=$9, source=$10,
			updated_at=now(), version=version+1 WHERE id=$1 AND version=$2`,
			customerID, in.Version, in.Kind, in.Name, in.Phone, normPhone(in.Phone), in.Email, in.TaxCode, in.Address, in.Source)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return apperr.New(http.StatusConflict, "CONFLICT", "Người khác vừa sửa khách này. Đã tải bản mới, hãy thử lại.")
		}
		return nil
	})
	if err != nil {
		return c, err
	}
	return s.customer(ctx, s.db, a, customerID)
}

func (s *Service) AddContact(ctx context.Context, customerID string, in Contact) (Contact, error) {
	if err := s.mayEdit(ctx, customerID); err != nil {
		return in, err
	}
	in.ID = id.New()
	return in, s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		_, err := tx.Exec(ctx, `INSERT INTO crm_contacts (id, tenant_id, customer_id, name, title, phone, email) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
			in.ID, reqctx.TenantID(ctx), customerID, strings.TrimSpace(in.Name), in.Title, in.Phone, in.Email)
		return err
	})
}

func (s *Service) DeleteContact(ctx context.Context, customerID, contactID string) error {
	if err := s.mayEdit(ctx, customerID); err != nil {
		return err
	}
	return s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		_, err := tx.Exec(ctx, `DELETE FROM crm_contacts WHERE tenant_id=$1 AND customer_id=$2 AND id=$3`, reqctx.TenantID(ctx), customerID, contactID)
		return err
	})
}

func (s *Service) mayEdit(ctx context.Context, customerID string) error {
	a, err := s.writer(ctx)
	if err != nil {
		return err
	}
	c, err := s.customer(ctx, s.db, a, customerID)
	if err != nil {
		return err
	}
	if !c.CanEdit {
		return errNotYours
	}
	return nil
}

// ── handing over ──────────────────────────────────────────────────────────

// Assign gives customers and their open deals and tasks to someone. Deals already won or lost stay
// with the person who closed them.
func (s *Service) Assign(ctx context.Context, customerIDs []string, ownerID string) (int, error) {
	a, err := s.writer(ctx)
	if err != nil {
		return 0, err
	}
	if !a.leads() {
		return 0, apperr.Forbidden.WithMessage("Chỉ trưởng nhóm và quản trị giao lại được khách.")
	}
	owner, err := s.newOwner(ctx, a, ownerID)
	if err != nil {
		return 0, err
	}
	name := "danh sách chưa ai nhận"
	if owner != nil {
		if err := s.db.QueryRow(ctx, `SELECT display_name FROM users WHERE id = $1`, *owner).Scan(&name); err != nil {
			return 0, apperr.Internal.WithCause(err)
		}
	}
	moved, first := 0, ""
	err = s.change(ctx, func(tx pgx.Tx, emit func(string, string, map[string]any) error) error {
		for _, cid := range customerIDs {
			c, err := s.customer(ctx, tx, a, cid)
			if err != nil {
				return err
			}
			if !c.CanEdit {
				return errNotYours
			}
			if same(c.OwnerID, owner) {
				continue
			}
			moved++
			if _, err := tx.Exec(ctx, `UPDATE crm_customers SET owner_id=$2, updated_at=now(), version=version+1 WHERE id=$1`, cid, owner); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `UPDATE crm_tasks t SET assignee_id=$2, reminded_at=NULL FROM crm_deals d
				WHERE d.id=t.deal_id AND d.customer_id=$1 AND t.done_at IS NULL AND t.assignee_id IS NOT DISTINCT FROM $3`, cid, owner, c.OwnerID); err != nil {
				return err
			}
			deals, err := collect(ctx, tx, `UPDATE crm_deals SET owner_id=$2, version=version+1
				WHERE customer_id=$1 AND won_at IS NULL AND lost_at IS NULL RETURNING id`, func(r pgx.Rows, v *string) error { return r.Scan(v) }, cid, owner)
			if err != nil {
				return err
			}
			for _, d := range deals {
				if first == "" {
					first = d
				}
				if err := record(ctx, tx, d, "event", "Giao cho "+name); err != nil {
					return err
				}
				if err := emit("deal.assigned", d, map[string]any{"deal_id": d, "customer": c.Name, "owner": name}); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err == nil && moved > 0 {
		s.audit.Record(ctx, "crm.customers_assigned", "crm", "", map[string]any{"count": moved, "to": name})
		s.tellAssigned(ctx, owner, moved, first)
	}
	return moved, err
}

func same(a, b *string) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

// ── trash ─────────────────────────────────────────────────────────────────

const trashDays = 30

func (s *Service) DeleteCustomer(ctx context.Context, customerID string) error {
	a, err := s.writer(ctx)
	if err != nil {
		return err
	}
	if !a.Delete {
		return apperr.Forbidden.WithMessage("Bạn không có quyền xóa khách.")
	}
	c, err := s.customer(ctx, s.db, a, customerID)
	if err != nil {
		return err
	}
	if !c.CanEdit {
		return errNotYours
	}
	err = s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		_, err := tx.Exec(ctx, `UPDATE crm_customers SET deleted_at=now() WHERE id=$1`, customerID)
		return err
	})
	if err == nil {
		s.audit.Record(ctx, "crm.customer_deleted", "crm", customerID, map[string]any{"name": c.Name})
	}
	return err
}

type Trashed struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	OwnerName string    `json:"owner_name"`
	DeletedAt time.Time `json:"deleted_at"`
}

const inTrash = ` c.tenant_id = $1 AND c.deleted_at IS NOT NULL AND ($2 OR c.owner_id = ANY($3) OR ($4 AND c.owner_id IS NULL)) `

func (s *Service) Trash(ctx context.Context) ([]Trashed, error) {
	a, err := s.deleter(ctx)
	if err != nil {
		return nil, err
	}
	return collect(ctx, s.db, `SELECT c.id, c.name, COALESCE(u.display_name, ''), c.deleted_at FROM crm_customers c LEFT JOIN users u ON u.id = c.owner_id
		WHERE `+inTrash+` ORDER BY c.deleted_at DESC LIMIT 200`,
		func(r pgx.Rows, t *Trashed) error { return r.Scan(&t.ID, &t.Name, &t.OwnerName, &t.DeletedAt) },
		reqctx.TenantID(ctx), a.EditAll, a.Edit, a.Unassigned)
}

func (s *Service) deleter(ctx context.Context) (Access, error) {
	a, err := s.writer(ctx)
	if err == nil && !a.Delete {
		err = apperr.Forbidden
	}
	return a, err
}

func (s *Service) Restore(ctx context.Context, customerID string) error {
	a, err := s.deleter(ctx)
	if err != nil {
		return err
	}
	return s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		tag, err := tx.Exec(ctx, `UPDATE crm_customers c SET deleted_at=NULL WHERE `+inTrash+` AND c.id=$5`,
			reqctx.TenantID(ctx), a.EditAll, a.Edit, a.Unassigned, customerID)
		if err == nil && tag.RowsAffected() == 0 {
			return apperr.NotFound
		}
		return err
	})
}

// ── Excel in and out ──────────────────────────────────────────────────────

type ImportRow struct {
	Name    string `json:"name"`
	Phone   string `json:"phone"`
	Contact string `json:"contact"`
	Email   string `json:"email"`
	Address string `json:"address"`
	Value   int64  `json:"value"`
}

type ImportResult struct {
	Rows    []ImportLine `json:"rows"`
	Created int          `json:"created"`
}

type ImportLine struct {
	Status string `json:"status"` // new, duplicate, error
	Note   string `json:"note"`
}

// Import checks a list of customers and, unless dryRun, adds the new ones in one transaction.
// Repeated numbers inside the file count as duplicates too.
func (s *Service) Import(ctx context.Context, in []ImportRow, ownerID string, dryRun bool) (ImportResult, error) {
	res := ImportResult{Rows: make([]ImportLine, len(in))}
	a, err := s.writer(ctx)
	if err != nil {
		return res, err
	}
	owner, err := s.newOwner(ctx, a, ownerID)
	if err != nil {
		return res, err
	}
	if _, err := s.Stages(ctx); err != nil {
		return res, err
	}
	seen := map[string]int{}
	fresh := []NewCustomer{}
	for i, r := range in {
		c := NewCustomer{CustomerInput: CustomerInput{Name: r.Name, Phone: r.Phone, Email: r.Email, Address: r.Address, Source: "Nhập từ Excel"}, Contact: r.Contact, Value: r.Value}
		if err := c.clean(); err != nil {
			res.Rows[i] = ImportLine{"error", apperr.As(err).Message}
			continue
		}
		if len(c.Name) > 400 || len(c.Address) > 900 || c.Value < 0 || c.Value > 1e15 || (c.Email != "" && !strings.Contains(c.Email, "@")) {
			res.Rows[i] = ImportLine{"error", "Tên, địa chỉ, email hoặc giá trị chưa hợp lệ."}
			continue
		}
		n := normPhone(c.Phone)
		if first, ok := seen[n]; ok && n != "" {
			res.Rows[i] = ImportLine{"duplicate", fmt.Sprintf("Trùng số với dòng %d", first+1)}
			continue
		}
		dup, err := s.duplicate(ctx, s.db, a, c.Phone)
		if err != nil {
			return res, err
		}
		if dup.Found {
			who := dup.OwnerName
			if who == "" {
				who = "chưa ai"
			}
			res.Rows[i] = ImportLine{"duplicate", "Đã có trong Lạc, " + who + " phụ trách"}
			continue
		}
		if n != "" {
			seen[n] = i
		}
		res.Rows[i] = ImportLine{Status: "new"}
		fresh = append(fresh, c)
	}
	if dryRun || len(fresh) == 0 {
		return res, nil
	}
	err = s.change(ctx, func(tx pgx.Tx, emit func(string, string, map[string]any) error) error {
		for _, c := range fresh {
			if _, err := s.insertCustomer(ctx, tx, a, c, owner, emit); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return res, err
	}
	res.Created = len(fresh)
	s.audit.Record(ctx, "crm.imported", "crm", "", map[string]any{"count": res.Created})
	return res, nil
}

// Export writes every deal the caller may see as CSV (Excel opens it). Each export is logged.
func (s *Service) Export(ctx context.Context) (func(io.Writer) error, error) {
	a, err := s.reader(ctx)
	if err != nil {
		return nil, err
	}
	if !a.Export {
		return nil, apperr.Forbidden.WithMessage("Bạn không có quyền xuất danh sách khách.")
	}
	deals, err := s.queryDeals(ctx, s.db, a, ` ORDER BY c.name, d.created_at`)
	if err != nil {
		return nil, err
	}
	stages, err := s.Stages(ctx)
	if err != nil {
		return nil, err
	}
	name := map[string]string{}
	for _, st := range stages {
		name[st.ID] = st.Name
	}
	s.audit.Record(ctx, "crm.exported", "crm", "", map[string]any{"count": len(deals)})
	return func(w io.Writer) error {
		if _, err := io.WriteString(w, "\ufeff"); err != nil { // Excel needs the mark to read UTF-8
			return err
		}
		cw := csv.NewWriter(w)
		_ = cw.Write([]string{"Khách", "Liên hệ", "Điện thoại", "Giai đoạn", "Giá trị", "Phụ trách", "Việc tiếp theo", "Hạn", "Lý do thua"})
		for _, d := range deals {
			next, due := "", ""
			if d.Next != nil {
				next, due = d.Next.Title, dmy(d.Next.DueOn)
			}
			stage := name[d.StageID]
			if d.LostAt != nil {
				stage = "Không mua"
			}
			_ = cw.Write([]string{cell(d.Customer), cell(d.Contact), spaced(d.Phone), cell(stage), fmt.Sprint(d.Value), cell(d.OwnerName), cell(next), due, d.LostReason})
		}
		cw.Flush()
		return cw.Error()
	}, nil
}

// cell stops Excel from running a customer's name as a formula.
func cell(s string) string {
	if s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		return "'" + s
	}
	return s
}

// spaced writes 0903118224 as "0903 118 224", or Excel would read a number and drop the leading 0.
func spaced(p string) string {
	if d := digits(p); d == p && len(d) == 10 {
		return d[:4] + " " + d[4:7] + " " + d[7:]
	}
	return cell(p)
}
