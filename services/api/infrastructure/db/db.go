// Package db owns the PostgreSQL connection pool.
package db

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/reqctx"
)

// Connect opens a pgx pool and verifies connectivity.
func Connect(ctx context.Context, url string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("parse database url: %w", err)
	}
	cfg.MaxConns = 20
	cfg.MaxConnLifetime = time.Hour
	cfg.HealthCheckPeriod = 30 * time.Second
	// Bind the request's tenant to the connection so Postgres RLS (migration 00027)
	// enforces isolation. Every acquire overwrites the value, so nothing leaks between
	// requests. shortcut: one extra round trip per acquire, cache per conn if it shows in profiles.
	cfg.BeforeAcquire = func(ctx context.Context, c *pgx.Conn) bool {
		tid := ""
		if t, ok := reqctx.TenantFrom(ctx); ok {
			tid = t.ID
		}
		_, err := c.Exec(ctx, "SELECT set_config('app.tenant_id', $1, false)", tid)
		return err == nil
	}

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("create pool: %w", err)
	}

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return pool, nil
}
