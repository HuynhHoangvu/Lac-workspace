// Package billing exposes real seat and storage usage plus seat purchase orders for /admin/billing.
// Payment collection is not wired: orders stay pending_payment (see docs).
package billing

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/reqctx"
)

type Deps struct{ DB *pgxpool.Pool }

type Service struct{ db *pgxpool.Pool }

func New(d Deps) *Service { return &Service{db: d.DB} }

type Order struct {
	ID        string    `json:"id"`
	Seats     int       `json:"seats"`
	Amount    int64     `json:"amount_vnd"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"created_at"`
}

type Overview struct {
	PlanCode       string  `json:"plan_code"`
	PricePerSeat   int64   `json:"price_per_seat_vnd"`
	SeatsUsed      int     `json:"seats_used"`
	SeatsPurchased int     `json:"seats_purchased"`
	StorageUsed    int64   `json:"storage_used_bytes"`
	StorageLimit   int64   `json:"storage_limit_bytes"`
	Orders         []Order `json:"orders"`
}

func adminOnly(ctx context.Context) (reqctx.Tenant, error) {
	t, _ := reqctx.TenantFrom(ctx)
	if t.Role != "OWNER" && t.Role != "ADMIN" {
		return t, apperr.Forbidden
	}
	return t, nil
}

func wrap(err error) error {
	if err == nil {
		return nil
	}
	var ae *apperr.Error
	if errors.As(err, &ae) {
		return err
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound
	}
	return apperr.Internal.WithCause(err)
}

func (s *Service) Overview(ctx context.Context) (Overview, error) {
	t, err := adminOnly(ctx)
	if err != nil {
		return Overview{}, err
	}
	if _, err := s.db.Exec(ctx, `INSERT INTO billing_subscriptions(tenant_id) VALUES ($1) ON CONFLICT DO NOTHING`, t.ID); err != nil {
		return Overview{}, wrap(err)
	}
	var o Overview
	var limitGB int64
	err = s.db.QueryRow(ctx, `SELECT plan_code, price_per_seat, seats_purchased, storage_limit_gb,
		(SELECT count(*) FROM memberships WHERE tenant_id=$1 AND status='active'),
		(SELECT COALESCE(sum(size_bytes),0) FROM files WHERE tenant_id=$1 AND status='ready')
		FROM billing_subscriptions WHERE tenant_id=$1`, t.ID).Scan(&o.PlanCode, &o.PricePerSeat, &o.SeatsPurchased, &limitGB, &o.SeatsUsed, &o.StorageUsed)
	if err != nil {
		return Overview{}, wrap(err)
	}
	o.StorageLimit = limitGB << 30
	o.Orders = []Order{}
	rows, err := s.db.Query(ctx, `SELECT id, seats, amount_vnd, status, created_at FROM billing_orders
		WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 50`, t.ID)
	if err != nil {
		return Overview{}, wrap(err)
	}
	defer rows.Close()
	for rows.Next() {
		var ord Order
		if err := rows.Scan(&ord.ID, &ord.Seats, &ord.Amount, &ord.Status, &ord.CreatedAt); err != nil {
			return Overview{}, wrap(err)
		}
		o.Orders = append(o.Orders, ord)
	}
	return o, wrap(rows.Err())
}

// CreateOrder prices the order on the server from the stored per-seat price; the client only sends a count.
func (s *Service) CreateOrder(ctx context.Context, seats int) (Order, error) {
	t, err := adminOnly(ctx)
	if err != nil {
		return Order{}, err
	}
	if seats < 1 || seats > 1000 {
		return Order{}, apperr.Validation
	}
	ident, _ := reqctx.IdentityFrom(ctx)
	var o Order
	err = s.db.QueryRow(ctx, `INSERT INTO billing_orders(tenant_id, seats, amount_vnd, created_by)
		SELECT $1, $2::int, price_per_seat * $2::bigint, $3 FROM billing_subscriptions WHERE tenant_id=$1
		RETURNING id, seats, amount_vnd, status, created_at`, t.ID, seats, ident.UserID).Scan(&o.ID, &o.Seats, &o.Amount, &o.Status, &o.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) { // subscription row is created by the first Overview call
		if _, e := s.Overview(ctx); e != nil {
			return Order{}, e
		}
		return s.CreateOrder(ctx, seats)
	}
	return o, wrap(err)
}

// MarkPaid is called by the payment gateway integration once an order is paid: it flips the order
// to paid and adds its seats, in one transaction. Calling it again for a paid order changes nothing.
func (s *Service) MarkPaid(ctx context.Context, orderID string) (Order, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return Order{}, wrap(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var o Order
	var tenantID string
	err = tx.QueryRow(ctx, `UPDATE billing_orders SET status = 'paid' WHERE id = $1 AND status = 'pending_payment'
		RETURNING id, seats, amount_vnd, status, created_at, tenant_id`, orderID).
		Scan(&o.ID, &o.Seats, &o.Amount, &o.Status, &o.CreatedAt, &tenantID)
	if errors.Is(err, pgx.ErrNoRows) { // already paid is fine; cancelled or unknown is not
		err = s.db.QueryRow(ctx, `SELECT id, seats, amount_vnd, status, created_at FROM billing_orders WHERE id = $1 AND status = 'paid'`, orderID).
			Scan(&o.ID, &o.Seats, &o.Amount, &o.Status, &o.CreatedAt)
		return o, wrap(err)
	}
	if err != nil {
		return Order{}, wrap(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO billing_subscriptions(tenant_id) VALUES ($1) ON CONFLICT DO NOTHING`, tenantID); err != nil {
		return Order{}, wrap(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE billing_subscriptions SET seats_purchased = seats_purchased + $2 WHERE tenant_id = $1`, tenantID, o.Seats); err != nil {
		return Order{}, wrap(err)
	}
	return o, wrap(tx.Commit(ctx))
}

func (s *Service) CancelOrder(ctx context.Context, id string) (Order, error) {
	t, err := adminOnly(ctx)
	if err != nil {
		return Order{}, err
	}
	var o Order
	err = s.db.QueryRow(ctx, `UPDATE billing_orders SET status='cancelled' WHERE tenant_id=$1 AND id=$2 AND status='pending_payment'
		RETURNING id, seats, amount_vnd, status, created_at`, t.ID, id).Scan(&o.ID, &o.Seats, &o.Amount, &o.Status, &o.CreatedAt)
	return o, wrap(err)
}

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "billing" }

func (m *module) Routes(r chi.Router) {
	r.Route("/billing", func(g chi.Router) {
		// Called by the payment gateway, not by a logged-in user: authenticated by a shared secret.
		g.Post("/orders/{id}/paid", func(w http.ResponseWriter, r *http.Request) {
			want := os.Getenv("BILLING_WEBHOOK_SECRET")
			if want == "" {
				http.NotFound(w, r)
				return
			}
			if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Billing-Secret")), []byte(want)) != 1 {
				httpx.Fail(w, r, apperr.Unauthorized)
				return
			}
			o, err := m.svc.MarkPaid(r.Context(), chi.URLParam(r, "id"))
			reply(w, r, o, err)
		})
		g.Group(func(g chi.Router) {
			g.Use(m.require, m.tenant)
			g.Get("/", func(w http.ResponseWriter, r *http.Request) {
				o, err := m.svc.Overview(r.Context())
				reply(w, r, o, err)
			})
			g.Post("/orders", func(w http.ResponseWriter, r *http.Request) {
				var in struct {
					Seats int `json:"seats"`
				}
				if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&in); err != nil {
					httpx.Fail(w, r, apperr.Validation)
					return
				}
				o, err := m.svc.CreateOrder(r.Context(), in.Seats)
				reply(w, r, o, err)
			})
			g.Post("/orders/{id}/cancel", func(w http.ResponseWriter, r *http.Request) {
				o, err := m.svc.CancelOrder(r.Context(), chi.URLParam(r, "id"))
				reply(w, r, o, err)
			})
		})
	})
}

func reply(w http.ResponseWriter, r *http.Request, out any, err error) {
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, out)
}
