// Command api is the Lark modular-monolith backend: one binary that wires the
// infrastructure, registers every feature module, and serves the HTTP API.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/getsentry/sentry-go"

	"github.com/lark-platform/api/infrastructure/db"
	rds "github.com/lark-platform/api/infrastructure/redis"
	"github.com/lark-platform/api/infrastructure/storage"
	"github.com/lark-platform/api/internal/app"
	"github.com/lark-platform/api/shared/config"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})))

	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if dsn := os.Getenv("SENTRY_DSN"); dsn != "" {
		if err := sentry.Init(sentry.ClientOptions{Dsn: dsn, Environment: os.Getenv("API_ENV")}); err != nil {
			slog.Error("sentry init", "err", err)
		}
		defer sentry.Flush(2 * time.Second)
	}

	cfg, err := config.Load()
	if err != nil {
		return err
	}

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	redis, err := rds.Connect(ctx, cfg.RedisAddr, cfg.RedisPass)
	if err != nil {
		return err
	}
	defer func() { _ = redis.Close() }()

	store, err := storage.NewMinio(cfg.Storage)
	if err != nil {
		return err
	}

	handler := app.New(ctx, app.Deps{Config: cfg, DB: pool, Redis: redis, Storage: store})

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		slog.Info("api listening", "addr", cfg.Addr, "env", cfg.Env)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("server error", "err", err)
			stop()
		}
	}()

	<-ctx.Done()
	slog.Info("shutting down")
	shutCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return srv.Shutdown(shutCtx)
}
