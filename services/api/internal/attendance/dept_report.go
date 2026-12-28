package attendance

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

type PersonLine struct {
	UserID       string `json:"user_id"`
	Name         string `json:"name"`
	DaysWorked   int    `json:"days_worked"`
	Late         int    `json:"late"`
	Early        int    `json:"early"`
	LeaveDays    int    `json:"leave_days"`
	Absent       int    `json:"absent"`
	MissingClock int    `json:"missing_clock"`
	OutsideZone  int    `json:"outside_zone"`
	Pending      int    `json:"pending"`
}

type DeptLine struct {
	DeptID string       `json:"dept_id"`
	Name   string       `json:"name"`
	People []PersonLine `json:"people"`
	Total  PersonLine   `json:"total"` // sums of the people; UserID and Name are empty
}

// DepartmentReport is the monthly sheet rolled up by department, for HR, admins and heads (heads
// get their own people only). A person in two departments counts in both; people without a
// department are listed last for those who see everyone.
// shortcut: one sheet per person, fine for a few hundred people; precompute monthly when it is slow.
func (s *Service) DepartmentReport(ctx context.Context, month string) ([]DeptLine, error) {
	all, people, err := s.scope(ctx)
	if err != nil {
		return nil, wrap(err)
	}
	if !all && len(people) == 0 {
		return nil, apperr.Forbidden
	}
	if _, _, err := s.monthBounds(month); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	rows, err := s.pool.Query(ctx, `
		SELECT COALESCE(d.id, ''), COALESCE(d.name, 'Chưa vào phòng ban'), m.user_id, COALESCE(NULLIF(u.display_name, ''), m.user_id)
		FROM memberships m JOIN users u ON u.id = m.user_id
		LEFT JOIN department_members dm ON dm.tenant_id = m.tenant_id AND dm.user_id = m.user_id
		LEFT JOIN departments d ON d.id = dm.department_id
		WHERE m.tenant_id = $1 AND m.status = 'active' AND m.role <> 'GUEST'
		ORDER BY (d.id IS NULL), d.name, u.display_name`, tid)
	if err != nil {
		return nil, wrap(err)
	}
	type member struct{ dept, deptName, user, name string }
	members, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (member, error) {
		var m member
		return m, r.Scan(&m.dept, &m.deptName, &m.user, &m.name)
	})
	if err != nil {
		return nil, wrap(err)
	}
	sheets := map[string]Report{}
	var out []DeptLine
	idx := map[string]int{}
	for _, m := range members {
		if !all && !slices.Contains(people, m.user) {
			continue
		}
		rp, ok := sheets[m.user]
		if !ok {
			if rp, err = s.ReportFor(ctx, m.user, month); err != nil {
				return nil, err
			}
			sheets[m.user] = rp
		}
		i, ok := idx[m.dept]
		if !ok {
			i = len(out)
			idx[m.dept] = i
			out = append(out, DeptLine{DeptID: m.dept, Name: m.deptName, People: []PersonLine{}})
		}
		p := PersonLine{UserID: m.user, Name: m.name, DaysWorked: rp.DaysWorked, Late: rp.Late, Early: rp.Early, LeaveDays: rp.LeaveDays,
			Absent: rp.Absent, MissingClock: rp.MissingClock, OutsideZone: rp.OutsideZone, Pending: rp.Pending}
		out[i].People = append(out[i].People, p)
		t := &out[i].Total
		t.DaysWorked += p.DaysWorked
		t.Late += p.Late
		t.Early += p.Early
		t.LeaveDays += p.LeaveDays
		t.Absent += p.Absent
		t.MissingClock += p.MissingClock
		t.OutsideZone += p.OutsideZone
		t.Pending += p.Pending
	}
	return out, nil
}
