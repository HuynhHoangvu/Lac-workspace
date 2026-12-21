package okr

import (
	"context"
	"fmt"
	"log/slog"
	"time"
)

// Notifier sends bell notifications; the app wires it to the notifications service.
type Notifier interface {
	Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error
}

// staleAfter is how long a key result may go without a check-in before its owner is nudged.
const staleAfter = 7 * 24 * time.Hour

// RunReminders nudges, once per ISO week, the owners of key results in an active cycle that have
// not been checked in for a week.
func (s *Service) RunReminders(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.RemindOnce(ctx, time.Now())
		}
	}
}

// RemindOnce sends this week's reminders. The notification key carries the week, so calling it
// again in the same week sends nothing new.
func (s *Service) RemindOnce(ctx context.Context, now time.Time) {
	if s.notify == nil {
		return
	}
	// Runs with no tenant set, so RLS lets it see every workspace.
	rows, err := s.db.Query(ctx, `
		SELECT k.tenant_id, k.owner_id, count(*), min(k.objective_id)
		FROM okr_key_results k
		JOIN okr_objectives o ON o.id = k.objective_id
		JOIN okr_cycles c ON c.id = o.cycle_id AND c.status = 'active' AND $1::date BETWEEN c.start_date AND c.end_date
		JOIN memberships m ON m.tenant_id = k.tenant_id AND m.user_id = k.owner_id AND m.status = 'active'
		WHERE o.status <> 'achieved' AND k.current_value < k.target_value
		  AND GREATEST(k.created_at, (SELECT max(created_at) FROM okr_checkins ch WHERE ch.key_result_id = k.id)) < $2
		GROUP BY k.tenant_id, k.owner_id`, now, now.Add(-staleAfter))
	if err != nil {
		slog.Warn("okr reminders", "err", err)
		return
	}
	type due struct {
		tenantID, userID, objectiveID string
		n                             int
	}
	var list []due
	for rows.Next() {
		var d due
		if err := rows.Scan(&d.tenantID, &d.userID, &d.n, &d.objectiveID); err != nil {
			rows.Close()
			slog.Warn("okr reminders", "err", err)
			return
		}
		list = append(list, d)
	}
	rows.Close()
	y, w := now.ISOWeek()
	for _, d := range list {
		key := fmt.Sprintf("okr-remind:%s:%d-W%02d", d.userID, y, w)
		_ = s.notify.Notify(ctx, d.tenantID, []string{d.userID}, key, "okr.reminder",
			"Cập nhật tiến độ OKR",
			fmt.Sprintf("Bạn có %d kết quả then chốt chưa cập nhật hơn 7 ngày. Dành vài phút cập nhật tiến độ nhé.", d.n),
			d.objectiveID, map[string]any{"link": "/okr?objective=" + d.objectiveID})
	}
}
