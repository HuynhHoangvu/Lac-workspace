// Package system exposes health and readiness endpoints (blueprint §39).
package system

import (
	"context"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type Module struct {
	DB    *pgxpool.Pool
	Redis *redis.Client
}

func (m *Module) Name() string { return "system" }

// Routes here are mounted at the root, not under /api/v1 — see main.
func (m *Module) Routes(r chi.Router) {
	r.Get("/health", m.health)
	r.Get("/ready", m.ready)
}

// health is a liveness probe: the process is up.
func (m *Module) health(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write([]byte(`{"data":{"status":"ok"}}`))
}

// ready is a readiness probe: dependencies are reachable.
func (m *Module) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()

	w.Header().Set("Content-Type", "application/json")
	if err := m.DB.Ping(ctx); err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"error":{"code":"NOT_READY","message":"database unavailable"}}`))
		return
	}
	if err := m.Redis.Ping(ctx).Err(); err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"error":{"code":"NOT_READY","message":"redis unavailable"}}`))
		return
	}
	_, _ = w.Write([]byte(`{"data":{"status":"ready"}}`))
}
