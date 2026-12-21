package tests

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/infrastructure/db"
	"github.com/lark-platform/api/shared/reqctx"
)

// TestRLSTenantIsolation proves migration 00027: a tenant-scoped request cannot read or write
// another tenant's rows. LARK_TEST_ADMIN_DATABASE_URL must be a superuser DSN of a migrated DB.
func TestRLSTenantIsolation(t *testing.T) {
	adminDSN, appDSN := os.Getenv("LARK_TEST_ADMIN_DATABASE_URL"), os.Getenv("LARK_TEST_APP_DATABASE_URL")
	if adminDSN == "" || appDSN == "" {
		t.Skip("set LARK_TEST_ADMIN_DATABASE_URL and LARK_TEST_APP_DATABASE_URL (non-superuser role)")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, adminDSN)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	for _, q := range []string{
		`DELETE FROM meeting_rooms`,
		`DELETE FROM tenants WHERE id IN ('rls-a','rls-b')`,
		`INSERT INTO tenants(id, name, slug) VALUES ('rls-a','A','rls-a'),('rls-b','B','rls-b')`,
		`INSERT INTO meeting_rooms(tenant_id, name) VALUES ('rls-a','room-a'),('rls-b','room-b')`,
	} {
		if _, err := admin.Exec(ctx, q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	app, err := db.Connect(ctx, appDSN)
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()

	names := func(c context.Context) []string {
		rows, err := app.Query(c, `SELECT name FROM meeting_rooms ORDER BY name`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var out []string
		for rows.Next() {
			var n string
			_ = rows.Scan(&n)
			out = append(out, n)
		}
		return out
	}
	as := func(id string) context.Context { return reqctx.WithTenant(ctx, reqctx.Tenant{ID: id}) }

	if got := names(as("rls-a")); len(got) != 1 || got[0] != "room-a" {
		t.Fatalf("tenant A saw %v", got)
	}
	if got := names(as("rls-b")); len(got) != 1 || got[0] != "room-b" {
		t.Fatalf("tenant B saw %v", got)
	}
	// Repeat A after B on the pool: the setting must not leak between acquires.
	if got := names(as("rls-a")); len(got) != 1 || got[0] != "room-a" {
		t.Fatalf("tenant A after B saw %v", got)
	}
	if got := names(ctx); len(got) != 2 {
		t.Fatalf("unscoped path should see all rows, got %v", got)
	}
	if _, err := app.Exec(as("rls-a"), `INSERT INTO meeting_rooms(tenant_id, name) VALUES ('rls-b','evil')`); err == nil {
		t.Fatal("tenant A inserted a row for tenant B")
	}
	if tag, _ := app.Exec(as("rls-a"), `DELETE FROM meeting_rooms WHERE tenant_id='rls-b'`); tag.RowsAffected() != 0 {
		t.Fatal("tenant A deleted tenant B rows")
	}
}

// Every table holding tenant data must have row-level security on, including tables added after 00027.
func TestRLSOnEveryTenantTable(t *testing.T) {
	adminDSN := os.Getenv("LARK_TEST_ADMIN_DATABASE_URL")
	if adminDSN == "" {
		t.Skip("set LARK_TEST_ADMIN_DATABASE_URL")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, adminDSN)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	rows, err := admin.Query(ctx, `
		SELECT c.relname FROM pg_class c
		JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
		WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
		  AND NOT (c.relrowsecurity AND c.relforcerowsecurity)`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var name string
		_ = rows.Scan(&name)
		t.Errorf("table %s has tenant_id but no forced row-level security", name)
	}
}
