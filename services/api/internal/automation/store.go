package automation

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

type store struct{ db *pgxpool.Pool }

type Automation struct {
	ID            string
	TenantID      string
	Name          string
	TriggerType   string
	TriggerConfig []byte
	Status        string
	CreatedBy     string
	LastRunAt     *time.Time
	CreatedAt     time.Time
}

type Step struct {
	ID       string
	Position int
	Kind     string
	Config   []byte
}

type Run struct {
	ID           string
	AutomationID string
	TenantID     string
	Status       string
	TriggerData  []byte
	Log          []byte
	Error        *string
	StartedAt    time.Time
	FinishedAt   *time.Time
}

const autoCols = `id, tenant_id, name, trigger_type, trigger_config, status, created_by, last_run_at, created_at`

func scanAutomation(row pgx.Row) (Automation, error) {
	var a Automation
	err := row.Scan(&a.ID, &a.TenantID, &a.Name, &a.TriggerType, &a.TriggerConfig,
		&a.Status, &a.CreatedBy, &a.LastRunAt, &a.CreatedAt)
	return a, err
}

func (s *store) createAutomation(ctx context.Context, a Automation) (Automation, error) {
	a.ID = id.New()
	row := s.db.QueryRow(ctx,
		`INSERT INTO automations (id, tenant_id, name, trigger_type, trigger_config, created_by)
		 VALUES ($1,$2,$3,$4,$5,$6) RETURNING `+autoCols,
		a.ID, a.TenantID, a.Name, a.TriggerType, a.TriggerConfig, a.CreatedBy)
	return scanAutomation(row)
}

func (s *store) listAutomations(ctx context.Context, tenantID string) ([]Automation, error) {
	rows, err := s.db.Query(ctx, `SELECT `+autoCols+` FROM automations WHERE tenant_id = $1 ORDER BY created_at DESC`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Automation
	for rows.Next() {
		a, err := scanAutomation(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *store) automationByID(ctx context.Context, tenantID, autoID string) (Automation, error) {
	a, err := scanAutomation(s.db.QueryRow(ctx,
		`SELECT `+autoCols+` FROM automations WHERE id = $1 AND tenant_id = $2`, autoID, tenantID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Automation{}, apperr.NotFound
	}
	return a, err
}

func (s *store) updateAutomation(ctx context.Context, tenantID, autoID, name, status string, triggerConfig []byte) (Automation, error) {
	a, err := scanAutomation(s.db.QueryRow(ctx,
		`UPDATE automations SET name = $3, status = $4, trigger_config = $5, updated_at = now()
		 WHERE id = $1 AND tenant_id = $2 RETURNING `+autoCols,
		autoID, tenantID, name, status, triggerConfig))
	if errors.Is(err, pgx.ErrNoRows) {
		return Automation{}, apperr.NotFound
	}
	return a, err
}

func (s *store) deleteAutomation(ctx context.Context, tenantID, autoID string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM automations WHERE id = $1 AND tenant_id = $2`, autoID, tenantID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) touchLastRun(ctx context.Context, autoID string) {
	_, _ = s.db.Exec(ctx, `UPDATE automations SET last_run_at = now() WHERE id = $1`, autoID)
}

// ── steps ─────────────────────────────────────────────────────────────────

func (s *store) replaceSteps(ctx context.Context, tenantID, autoID string, steps []Step) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `DELETE FROM automation_steps WHERE automation_id = $1 AND tenant_id = $2`, autoID, tenantID); err != nil {
		return err
	}
	for i, st := range steps {
		if _, err := tx.Exec(ctx,
			`INSERT INTO automation_steps (id, automation_id, tenant_id, position, kind, config)
			 VALUES ($1,$2,$3,$4,$5,$6)`,
			id.New(), autoID, tenantID, i, st.Kind, st.Config); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *store) listSteps(ctx context.Context, autoID string) ([]Step, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, position, kind, config FROM automation_steps
		 WHERE automation_id = $1 ORDER BY position`, autoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Step
	for rows.Next() {
		var st Step
		if err := rows.Scan(&st.ID, &st.Position, &st.Kind, &st.Config); err != nil {
			return nil, err
		}
		out = append(out, st)
	}
	return out, rows.Err()
}

// ── runs ──────────────────────────────────────────────────────────────────

func (s *store) startRun(ctx context.Context, autoID, tenantID string, triggerData []byte) (string, error) {
	runID := id.Prefixed("run")
	_, err := s.db.Exec(ctx,
		`INSERT INTO automation_runs (id, automation_id, tenant_id, trigger_data)
		 VALUES ($1,$2,$3,$4)`, runID, autoID, tenantID, triggerData)
	return runID, err
}

func (s *store) finishRun(ctx context.Context, runID, status string, logJSON []byte, errMsg string) {
	var e *string
	if errMsg != "" {
		e = &errMsg
	}
	_, _ = s.db.Exec(ctx,
		`UPDATE automation_runs SET status = $2, log = $3, error = $4, finished_at = now()
		 WHERE id = $1`, runID, status, logJSON, e)
}

func (s *store) listRuns(ctx context.Context, tenantID, autoID string, limit int) ([]Run, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, automation_id, tenant_id, status, trigger_data, log, error, started_at, finished_at
		 FROM automation_runs WHERE tenant_id = $1 AND automation_id = $2
		 ORDER BY started_at DESC LIMIT $3`, tenantID, autoID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Run
	for rows.Next() {
		var r Run
		if err := rows.Scan(&r.ID, &r.AutomationID, &r.TenantID, &r.Status, &r.TriggerData,
			&r.Log, &r.Error, &r.StartedAt, &r.FinishedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// activeByEventType returns active automations in a tenant whose event trigger
// matches the given event type.
func (s *store) activeByEventType(ctx context.Context, tenantID, eventType string) ([]Automation, error) {
	rows, err := s.db.Query(ctx,
		`SELECT `+autoCols+` FROM automations
		 WHERE tenant_id = $1 AND status = 'active' AND trigger_type = 'event'
		   AND trigger_config->>'event_type' = $2`, tenantID, eventType)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Automation
	for rows.Next() {
		a, err := scanAutomation(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// dueSchedules claims due schedule automations atomically (last_run_at = now()) so two ticks or
// two API instances never run the same one.
func (s *store) dueSchedules(ctx context.Context) ([]Automation, error) {
	rows, err := s.db.Query(ctx,
		`UPDATE automations SET last_run_at = now()
		 WHERE id IN (SELECT id FROM automations
		   WHERE status = 'active' AND trigger_type = 'schedule'
		     AND (trigger_config->>'every_minutes') ~ '^[0-9]+$'
		     AND (last_run_at IS NULL
		       OR last_run_at + ((trigger_config->>'every_minutes')::int * interval '1 minute') <= now())
		   FOR UPDATE SKIP LOCKED)
		 RETURNING `+autoCols)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Automation
	for rows.Next() {
		a, err := scanAutomation(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}
