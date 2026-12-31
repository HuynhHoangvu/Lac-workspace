package crm

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

type StageSum struct {
	StageID string `json:"stage_id"`
	Count   int    `json:"count"`
	Value   int64  `json:"value"`
}

type PersonSum struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Open      int    `json:"open"`
	OpenValue int64  `json:"open_value"`
	Won       int64  `json:"won"`
	WonCount  int    `json:"won_count"`
	Target    int64  `json:"target"`
	Overdue   int    `json:"overdue"`   // open tasks past their day
	DueToday  int    `json:"due_today"` // open tasks for today
}

type ReasonSum struct {
	Reason string `json:"reason"`
	Count  int    `json:"count"`
	Value  int64  `json:"value"`
}

// Summary is the figures of the people this caller answers for, for one month.
type Summary struct {
	Month      string      `json:"month"`
	Won        int64       `json:"won"`
	WonCount   int         `json:"won_count"`
	WonBefore  int64       `json:"won_before"` // the month before, up to the same day
	WonToday   int64       `json:"won_today"`
	RecentWon  []Deal      `json:"recent_won"` // this month's latest closed deals, newest first
	Target     int64       `json:"target"`
	Open       int         `json:"open"`
	OpenValue  int64       `json:"open_value"`
	Idle       int         `json:"idle"`
	IdleValue  int64       `json:"idle_value"`
	Unassigned int         `json:"unassigned"`
	Lost       int         `json:"lost"`
	Stages     []StageSum  `json:"stages"`
	People     []PersonSum `json:"people"`
	Reasons    []ReasonSum `json:"reasons"`
	BigLost    []Deal      `json:"big_lost"`
	Stuck      []Deal      `json:"stuck"` // open deals, longest without activity first
}

// scope is whose figures a person answers for. It is Edit, not See: with the policy "sellers see
// the whole department" a seller's own page still counts only their own sales.
func (a Access) scope() (all bool, ids []string) {
	if a.Role == "viewer" {
		return a.SeeAll, a.See
	}
	return a.EditAll, a.Edit
}

// Summary computes won figures from the person who closed each deal, and everything still open from
// who looks after the customer now.
func (s *Service) Summary(ctx context.Context, month string) (Summary, error) {
	a, err := s.reader(ctx)
	if err != nil {
		return Summary{}, err
	}
	now := s.now().In(vn)
	if month == "" {
		month = now.Format("2006-01")
	}
	from, to := monthRange(month)
	month = from.Format("2006-01")
	prev := from.AddDate(0, -1, 0)
	prevTo := from
	if month == now.Format("2006-01") { // compare with the same number of days
		if t := prev.Add(now.Sub(from)); t.Before(from) {
			prevTo = t
		}
	}
	all, ids := a.scope()
	tid := reqctx.TenantID(ctx)
	r := Summary{Month: month}

	const mine = ` d.tenant_id=$1 AND ($2 OR d.owner_id = ANY($3)) AND c.deleted_at IS NULL `
	const from1 = ` FROM crm_deals d JOIN crm_customers c ON c.id=d.customer_id WHERE `
	err = s.db.QueryRow(ctx, `SELECT
		COALESCE(sum(d.value) FILTER (WHERE d.won_at >= $4 AND d.won_at < $5), 0)::bigint,
		count(*) FILTER (WHERE d.won_at >= $4 AND d.won_at < $5),
		COALESCE(sum(d.value) FILTER (WHERE d.won_at >= $6 AND d.won_at < $7), 0)::bigint,
		count(*) FILTER (WHERE d.won_at IS NULL AND d.lost_at IS NULL),
		COALESCE(sum(d.value) FILTER (WHERE d.won_at IS NULL AND d.lost_at IS NULL), 0)::bigint,
		count(*) FILTER (WHERE d.won_at IS NULL AND d.lost_at IS NULL AND d.last_activity_at < now() - make_interval(days => $8)),
		COALESCE(sum(d.value) FILTER (WHERE d.won_at IS NULL AND d.lost_at IS NULL AND d.last_activity_at < now() - make_interval(days => $8)), 0)::bigint,
		count(*) FILTER (WHERE d.lost_at >= $4 AND d.lost_at < $5),
		COALESCE(sum(d.value) FILTER (WHERE d.won_at >= $9), 0)::bigint`+from1+mine,
		tid, all, ids, from, to, prev, prevTo, a.Policy.IdleDays, time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, vn)).
		Scan(&r.Won, &r.WonCount, &r.WonBefore, &r.Open, &r.OpenValue, &r.Idle, &r.IdleValue, &r.Lost, &r.WonToday)
	if err != nil {
		return r, apperr.Internal.WithCause(err)
	}
	if a.Unassigned {
		if err := s.db.QueryRow(ctx, `SELECT count(*) FROM crm_customers WHERE tenant_id=$1 AND owner_id IS NULL AND deleted_at IS NULL`, tid).Scan(&r.Unassigned); err != nil {
			return r, apperr.Internal.WithCause(err)
		}
	}
	if r.Stages, err = collect(ctx, s.db, `SELECT d.stage_id, count(*), COALESCE(sum(d.value), 0)::bigint`+from1+mine+`
		AND d.lost_at IS NULL AND (d.won_at IS NULL OR (d.won_at >= $4 AND d.won_at < $5)) GROUP BY d.stage_id`,
		func(rows pgx.Rows, x *StageSum) error { return rows.Scan(&x.StageID, &x.Count, &x.Value) }, tid, all, ids, from, to); err != nil {
		return r, err
	}
	if r.Reasons, err = collect(ctx, s.db, `SELECT d.lost_reason, count(*), COALESCE(sum(d.value), 0)::bigint`+from1+mine+`
		AND d.lost_at >= $4 AND d.lost_at < $5 GROUP BY 1 ORDER BY 2 DESC`,
		func(rows pgx.Rows, x *ReasonSum) error { return rows.Scan(&x.Reason, &x.Count, &x.Value) }, tid, all, ids, from, to); err != nil {
		return r, err
	}
	// Everyone in scope who sells, has a target, or closed something this month (also if they left).
	if r.People, err = collect(ctx, s.db, `
		SELECT u.id, u.display_name, COALESCE(o.n, 0), COALESCE(o.v, 0)::bigint, COALESCE(w.v, 0)::bigint, COALESCE(w.n, 0), COALESCE(g.amount, 0),
		       COALESCE(t.late, 0), COALESCE(t.today, 0)
		FROM users u
		LEFT JOIN crm_roles cr ON cr.tenant_id=$1 AND cr.user_id=u.id
		LEFT JOIN crm_targets g ON g.tenant_id=$1 AND g.user_id=u.id AND g.month=$6
		LEFT JOIN (SELECT d.owner_id, count(*) n, sum(d.value) v`+from1+mine+`AND d.won_at IS NULL AND d.lost_at IS NULL GROUP BY 1) o ON o.owner_id=u.id
		LEFT JOIN (SELECT d.owner_id, count(*) n, sum(d.value) v`+from1+mine+`AND d.won_at >= $4 AND d.won_at < $5 GROUP BY 1) w ON w.owner_id=u.id
		LEFT JOIN (SELECT t.assignee_id, count(*) FILTER (WHERE t.due_on < $7::date) late, count(*) FILTER (WHERE t.due_on = $7::date) today
		           FROM crm_tasks t JOIN crm_deals d ON d.id=t.deal_id JOIN crm_customers c ON c.id=d.customer_id
		           WHERE t.tenant_id=$1 AND t.done_at IS NULL AND c.deleted_at IS NULL GROUP BY 1) t ON t.assignee_id=u.id
		WHERE ($2 OR u.id = ANY($3)) AND (cr.role IN ('seller','lead') OR g.amount > 0 OR o.n > 0 OR w.n > 0)
		ORDER BY 5 DESC, 4 DESC, 2`,
		func(rows pgx.Rows, x *PersonSum) error {
			return rows.Scan(&x.ID, &x.Name, &x.Open, &x.OpenValue, &x.Won, &x.WonCount, &x.Target, &x.Overdue, &x.DueToday)
		}, tid, all, ids, from, to, month, s.today()); err != nil {
		return r, err
	}
	for _, p := range r.People {
		r.Target += p.Target
	}
	if r.BigLost, err = s.queryDeals(ctx, s.db, a, ` AND ($6 OR d.owner_id = ANY($7)) AND d.lost_at >= $8 AND d.lost_at < $9 ORDER BY d.value DESC LIMIT 5`, all, ids, from, to); err != nil {
		return r, err
	}
	if r.RecentWon, err = s.queryDeals(ctx, s.db, a, ` AND ($6 OR d.owner_id = ANY($7)) AND d.won_at >= $8 AND d.won_at < $9 ORDER BY d.won_at DESC LIMIT 5`, all, ids, from, to); err != nil {
		return r, err
	}
	r.Stuck, err = s.queryDeals(ctx, s.db, a, ` AND ($6 OR d.owner_id = ANY($7)) AND d.won_at IS NULL AND d.lost_at IS NULL ORDER BY d.last_activity_at LIMIT 5`, all, ids)
	return r, err
}
