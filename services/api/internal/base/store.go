package base

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

type store struct{ db *pgxpool.Pool }

type Base struct {
	ID        string
	TenantID  string
	Name      string
	Icon      *string
	CreatedAt time.Time
}

type Table struct {
	ID       string
	BaseID   string
	TenantID string
	Name     string
	Position float64
}

type Field struct {
	ID        string
	TableID   string
	TenantID  string
	Name      string
	Type      string
	Config    []byte
	Position  float64
	IsPrimary bool
}

type View struct {
	ID       string
	TableID  string
	TenantID string
	Name     string
	Type     string
	Config   []byte
	Position float64
}

type Record struct {
	ID        string
	TableID   string
	TenantID  string
	Data      []byte
	Position  float64
	CreatedAt time.Time
	UpdatedAt time.Time
}

// ── bases ─────────────────────────────────────────────────────────────────

func (s *store) createBase(ctx context.Context, tenantID, name string, icon *string, by string) (Base, error) {
	b := Base{ID: id.New(), TenantID: tenantID, Name: name, Icon: icon}
	err := s.db.QueryRow(ctx,
		`INSERT INTO bases (id, tenant_id, name, icon, created_by) VALUES ($1,$2,$3,$4,$5)
		 RETURNING created_at`, b.ID, tenantID, name, icon, by).Scan(&b.CreatedAt)
	return b, err
}

func (s *store) listBases(ctx context.Context, tenantID string) ([]Base, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, tenant_id, name, icon, created_at FROM bases
		 WHERE tenant_id = $1 ORDER BY created_at`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Base
	for rows.Next() {
		var b Base
		if err := rows.Scan(&b.ID, &b.TenantID, &b.Name, &b.Icon, &b.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

func (s *store) baseByID(ctx context.Context, tenantID, baseID string) (Base, error) {
	var b Base
	err := s.db.QueryRow(ctx,
		`SELECT id, tenant_id, name, icon, created_at FROM bases WHERE id = $1 AND tenant_id = $2`,
		baseID, tenantID).Scan(&b.ID, &b.TenantID, &b.Name, &b.Icon, &b.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Base{}, apperr.NotFound
	}
	return b, err
}

// ── tables (+ default primary field + default grid view) ───────────────────

func (s *store) createTable(ctx context.Context, tenantID, baseID, name string) (Table, Field, View, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return Table{}, Field{}, View{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// base must exist in this tenant
	var ok bool
	if e := tx.QueryRow(ctx, `SELECT true FROM bases WHERE id=$1 AND tenant_id=$2`, baseID, tenantID).Scan(&ok); errors.Is(e, pgx.ErrNoRows) {
		return Table{}, Field{}, View{}, apperr.NotFound
	} else if e != nil {
		return Table{}, Field{}, View{}, e
	}

	t := Table{ID: id.New(), BaseID: baseID, TenantID: tenantID, Name: name}
	if _, err := tx.Exec(ctx,
		`INSERT INTO tables (id, base_id, tenant_id, name, position)
		 VALUES ($1,$2,$3,$4, (SELECT coalesce(max(position),0)+1 FROM tables WHERE base_id=$2))`,
		t.ID, baseID, tenantID, name); err != nil {
		return Table{}, Field{}, View{}, err
	}

	f := Field{ID: id.New(), TableID: t.ID, TenantID: tenantID, Name: "Name", Type: "TEXT",
		Config: []byte("{}"), Position: 0, IsPrimary: true}
	if _, err := tx.Exec(ctx,
		`INSERT INTO fields (id, table_id, tenant_id, name, type, config, position, is_primary)
		 VALUES ($1,$2,$3,'Name','TEXT','{}',0,true)`, f.ID, t.ID, tenantID); err != nil {
		return Table{}, Field{}, View{}, err
	}

	v := View{ID: id.New(), TableID: t.ID, TenantID: tenantID, Name: "Grid", Type: "GRID", Config: []byte("{}")}
	if _, err := tx.Exec(ctx,
		`INSERT INTO views (id, table_id, tenant_id, name, type, config, position)
		 VALUES ($1,$2,$3,'Grid','GRID','{}',0)`, v.ID, t.ID, tenantID); err != nil {
		return Table{}, Field{}, View{}, err
	}
	return t, f, v, tx.Commit(ctx)
}

func (s *store) listTables(ctx context.Context, tenantID, baseID string) ([]Table, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, base_id, tenant_id, name, position FROM tables
		 WHERE base_id = $1 AND tenant_id = $2 ORDER BY position, name`, baseID, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Table
	for rows.Next() {
		var t Table
		if err := rows.Scan(&t.ID, &t.BaseID, &t.TenantID, &t.Name, &t.Position); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *store) tableByID(ctx context.Context, tenantID, tableID string) (Table, error) {
	var t Table
	err := s.db.QueryRow(ctx,
		`SELECT id, base_id, tenant_id, name, position FROM tables WHERE id = $1 AND tenant_id = $2`,
		tableID, tenantID).Scan(&t.ID, &t.BaseID, &t.TenantID, &t.Name, &t.Position)
	if errors.Is(err, pgx.ErrNoRows) {
		return Table{}, apperr.NotFound
	}
	return t, err
}

// ── fields ────────────────────────────────────────────────────────────────

func (s *store) createField(ctx context.Context, tenantID, tableID, name, ftype string, config []byte) (Field, error) {
	f := Field{ID: id.New(), TableID: tableID, TenantID: tenantID, Name: name, Type: ftype, Config: config}
	err := s.db.QueryRow(ctx,
		`INSERT INTO fields (id, table_id, tenant_id, name, type, config, position)
		 VALUES ($1,$2,$3,$4,$5,$6, (SELECT coalesce(max(position),0)+1 FROM fields WHERE table_id=$2))
		 RETURNING position`,
		f.ID, tableID, tenantID, name, ftype, config).Scan(&f.Position)
	return f, err
}

func (s *store) listFields(ctx context.Context, tenantID, tableID string) ([]Field, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, table_id, tenant_id, name, type, config, position, is_primary
		 FROM fields WHERE table_id = $1 AND tenant_id = $2 ORDER BY position, name`, tableID, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Field
	for rows.Next() {
		var f Field
		if err := rows.Scan(&f.ID, &f.TableID, &f.TenantID, &f.Name, &f.Type, &f.Config, &f.Position, &f.IsPrimary); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *store) updateField(ctx context.Context, tenantID, fieldID, name string, config []byte) (Field, error) {
	var f Field
	err := s.db.QueryRow(ctx,
		`UPDATE fields SET name = $3, config = $4 WHERE id = $1 AND tenant_id = $2
		 RETURNING id, table_id, tenant_id, name, type, config, position, is_primary`,
		fieldID, tenantID, name, config).
		Scan(&f.ID, &f.TableID, &f.TenantID, &f.Name, &f.Type, &f.Config, &f.Position, &f.IsPrimary)
	if errors.Is(err, pgx.ErrNoRows) {
		return Field{}, apperr.NotFound
	}
	return f, err
}

func (s *store) deleteField(ctx context.Context, tenantID, fieldID string) error {
	ct, err := s.db.Exec(ctx,
		`DELETE FROM fields WHERE id = $1 AND tenant_id = $2 AND is_primary = false`, fieldID, tenantID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.BadRequest.WithFields(map[string]any{"field": "not found or is primary"})
	}
	return nil
}

// ── views ─────────────────────────────────────────────────────────────────

func (s *store) createView(ctx context.Context, tenantID, tableID, name, vtype string, config []byte) (View, error) {
	v := View{ID: id.New(), TableID: tableID, TenantID: tenantID, Name: name, Type: vtype, Config: config}
	err := s.db.QueryRow(ctx,
		`INSERT INTO views (id, table_id, tenant_id, name, type, config, position)
		 VALUES ($1,$2,$3,$4,$5,$6, (SELECT coalesce(max(position),0)+1 FROM views WHERE table_id=$2))
		 RETURNING position`,
		v.ID, tableID, tenantID, name, vtype, config).Scan(&v.Position)
	return v, err
}

func (s *store) listViews(ctx context.Context, tenantID, tableID string) ([]View, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id, table_id, tenant_id, name, type, config, position
		 FROM views WHERE table_id = $1 AND tenant_id = $2 ORDER BY position, name`, tableID, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []View
	for rows.Next() {
		var v View
		if err := rows.Scan(&v.ID, &v.TableID, &v.TenantID, &v.Name, &v.Type, &v.Config, &v.Position); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *store) viewByID(ctx context.Context, tenantID, viewID string) (View, error) {
	var v View
	err := s.db.QueryRow(ctx,
		`SELECT id, table_id, tenant_id, name, type, config, position FROM views
		 WHERE id = $1 AND tenant_id = $2`, viewID, tenantID).
		Scan(&v.ID, &v.TableID, &v.TenantID, &v.Name, &v.Type, &v.Config, &v.Position)
	if errors.Is(err, pgx.ErrNoRows) {
		return View{}, apperr.NotFound
	}
	return v, err
}

func (s *store) updateView(ctx context.Context, tenantID, viewID, name string, config []byte) (View, error) {
	var v View
	err := s.db.QueryRow(ctx,
		`UPDATE views SET name = $3, config = $4 WHERE id = $1 AND tenant_id = $2
		 RETURNING id, table_id, tenant_id, name, type, config, position`,
		viewID, tenantID, name, config).
		Scan(&v.ID, &v.TableID, &v.TenantID, &v.Name, &v.Type, &v.Config, &v.Position)
	if errors.Is(err, pgx.ErrNoRows) {
		return View{}, apperr.NotFound
	}
	return v, err
}

// ── records ───────────────────────────────────────────────────────────────

func (s *store) createRecord(ctx context.Context, tenantID, tableID string, data []byte, by string) (Record, error) {
	r := Record{ID: id.New(), TableID: tableID, TenantID: tenantID, Data: data}
	err := s.db.QueryRow(ctx,
		`INSERT INTO records (id, table_id, tenant_id, data, position, created_by)
		 VALUES ($1,$2,$3,$4, (SELECT coalesce(max(position),0)+1 FROM records WHERE table_id=$2), $5)
		 RETURNING position, created_at, updated_at`,
		r.ID, tableID, tenantID, data, by).Scan(&r.Position, &r.CreatedAt, &r.UpdatedAt)
	return r, err
}

func (s *store) recordTable(ctx context.Context, tenantID, recordID string) (string, error) {
	var tableID string
	err := s.db.QueryRow(ctx, `SELECT table_id FROM records WHERE id = $1 AND tenant_id = $2`, recordID, tenantID).Scan(&tableID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.NotFound
	}
	return tableID, err
}

func (s *store) updateRecord(ctx context.Context, tenantID, recordID string, data []byte) (Record, error) {
	var r Record
	err := s.db.QueryRow(ctx,
		`UPDATE records SET data = data || $3, updated_at = now()
		 WHERE id = $1 AND tenant_id = $2
		 RETURNING id, table_id, tenant_id, data, position, created_at, updated_at`,
		recordID, tenantID, data).
		Scan(&r.ID, &r.TableID, &r.TenantID, &r.Data, &r.Position, &r.CreatedAt, &r.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Record{}, apperr.NotFound
	}
	return r, err
}

func (s *store) deleteRecord(ctx context.Context, tenantID, recordID string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM records WHERE id = $1 AND tenant_id = $2`, recordID, tenantID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

// queryRecords applies a view's filter + sort config. fieldTypes maps field id
// -> type (from listFields).
func (s *store) queryRecords(ctx context.Context, tenantID, tableID string, cfg ViewConfig, fieldTypes map[string]string, limit, offset int) ([]Record, error) {
	args := []any{tableID, tenantID}
	q := `SELECT id, table_id, tenant_id, data, position, created_at, updated_at
	      FROM records WHERE table_id = $1 AND tenant_id = $2`
	if where := buildWhere(cfg.Filters, fieldTypes, &args); where != "" {
		q += " AND " + where
	}
	q += " ORDER BY " + buildOrderBy(cfg.Sorts, fieldTypes)
	args = append(args, limit)
	q += fmt.Sprintf(" LIMIT $%d", len(args))
	args = append(args, offset)
	q += fmt.Sprintf(" OFFSET $%d", len(args))

	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Record
	for rows.Next() {
		var r Record
		if err := rows.Scan(&r.ID, &r.TableID, &r.TenantID, &r.Data, &r.Position, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
