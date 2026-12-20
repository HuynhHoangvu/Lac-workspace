// Package observe exposes Prometheus metrics: HTTP latency/traffic/errors per route (the golden
// signals), Go runtime saturation, and the backlog gauges that tell us a background worker stopped.
package observe

import (
	"context"
	"crypto/subtle"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

var httpDur = promauto.NewHistogramVec(prometheus.HistogramOpts{
	Name:    "http_request_duration_seconds",
	Help:    "HTTP request latency by method, route pattern and status.",
	Buckets: []float64{.01, .025, .05, .1, .25, .5, 1, 2.5, 5, 10},
}, []string{"method", "route", "status"})

// Middleware records every request. The route label is the chi pattern (not the raw path), so
// ids in URLs do not blow up the label cardinality.
func Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		route := "unmatched"
		if rc := chi.RouteContext(r.Context()); rc != nil && rc.RoutePattern() != "" {
			route = rc.RoutePattern()
		}
		status := ww.Status()
		if status == 0 {
			status = http.StatusOK
		}
		httpDur.WithLabelValues(r.Method, route, strconv.Itoa(status)).Observe(time.Since(start).Seconds())
	})
}

// RegisterBacklog adds gauges read from the database at scrape time. A growing
// webhook_deliveries_pending means the dispatcher stopped; automation_runs_failed_1h is the error rate.
var once sync.Once

func RegisterBacklog(db *pgxpool.Pool) {
	once.Do(func() { registerBacklog(db) }) // global registry: tests build the app many times
}

func registerBacklog(db *pgxpool.Pool) {
	count := func(name, help, query string) {
		promauto.NewGaugeFunc(prometheus.GaugeOpts{Name: name, Help: help}, func() float64 {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			var n float64
			if err := db.QueryRow(ctx, query).Scan(&n); err != nil {
				return -1
			}
			return n
		})
	}
	count("webhook_deliveries_pending", "Webhook deliveries waiting to be sent or retried.",
		`SELECT count(*) FROM webhook_deliveries WHERE status = 'pending'`)
	count("webhook_deliveries_overdue", "Pending webhook deliveries more than 5 minutes late (dispatcher stalled).",
		`SELECT count(*) FROM webhook_deliveries WHERE status = 'pending' AND next_attempt_at < now() - interval '5 minutes'`)
	count("outbox_events_pending", "Events stored but not yet fully handled.",
		`SELECT count(*) FROM outbox_events WHERE status = 'pending'`)
	count("outbox_events_failed", "Events that exhausted their retries.",
		`SELECT count(*) FROM outbox_events WHERE status = 'failed'`)
	count("automation_runs_failed_1h", "Automation runs that failed in the last hour.",
		`SELECT count(*) FROM automation_runs WHERE status = 'failed' AND started_at > now() - interval '1 hour'`)
}

// Handler serves /metrics behind a bearer token. No token configured means 404: the endpoint is
// off unless an operator turns it on.
func Handler(token string) http.Handler {
	h := promhttp.Handler()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := []byte(r.Header.Get("Authorization"))
		want := []byte("Bearer " + token)
		if token == "" {
			http.NotFound(w, r)
			return
		}
		if subtle.ConstantTimeCompare(got, want) != 1 {
			w.Header().Set("WWW-Authenticate", "Bearer")
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		h.ServeHTTP(w, r)
	})
}
