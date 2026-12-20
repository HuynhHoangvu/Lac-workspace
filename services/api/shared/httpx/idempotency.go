package httpx

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/lark-platform/api/shared/apperr"
)

const (
	idemTTL     = 24 * time.Hour
	idemLock    = 60 * time.Second
	idemMaxBody = 1 << 20
)

type idemRecord struct {
	Status int         `json:"s"`
	Header http.Header `json:"h"`
	Body   []byte      `json:"b"`
}

type idemWriter struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (w *idemWriter) WriteHeader(code int) { w.status = code; w.ResponseWriter.WriteHeader(code) }
func (w *idemWriter) Write(p []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	if w.body.Len() <= idemMaxBody {
		w.body.Write(p)
	}
	return w.ResponseWriter.Write(p)
}

// Idempotency makes a POST that carries an `Idempotency-Key` header safe to retry: the first
// response (status < 500) is stored for 24h and replayed for the same caller, method, path and
// key; a retry that arrives while the first is still running gets 409. Requests without the
// header pass through. Redis errors fail open.
// shortcut: the request body is not compared, so reusing a key with a different body replays the
// first answer; add a body hash when clients need that check.
func Idempotency(rdb *redis.Client) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			key := r.Header.Get("Idempotency-Key")
			if r.Method != http.MethodPost || key == "" || len(key) > 128 {
				next.ServeHTTP(w, r)
				return
			}
			// Scoped by the caller's credentials, so one user's key never matches another's.
			h := sha256.Sum256([]byte(r.Header.Get("Authorization") + "\x00" + r.Header.Get("Cookie") +
				"\x00" + r.Method + " " + r.URL.Path + "\x00" + key))
			rk := "idem:" + hex.EncodeToString(h[:])
			ctx := r.Context()

			won, err := rdb.SetNX(ctx, rk, "pending", idemLock).Result()
			if err != nil {
				next.ServeHTTP(w, r)
				return
			}
			if !won {
				replayOrConflict(ctx, w, r, rdb, rk)
				return
			}

			rec := &idemWriter{ResponseWriter: w}
			next.ServeHTTP(rec, r)

			bg, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			if rec.status == 0 || rec.status >= 500 || rec.body.Len() > idemMaxBody {
				rdb.Del(bg, rk)
				return
			}
			raw, _ := json.Marshal(idemRecord{Status: rec.status, Header: w.Header(), Body: rec.body.Bytes()})
			rdb.Set(bg, rk, raw, idemTTL)
		})
	}
}

func replayOrConflict(ctx context.Context, w http.ResponseWriter, r *http.Request, rdb *redis.Client, rk string) {
	v, err := rdb.Get(ctx, rk).Bytes()
	var rec idemRecord
	if err != nil || json.Unmarshal(v, &rec) != nil {
		Fail(w, r, apperr.Conflict) // first request still running (or key just expired)
		return
	}
	for _, k := range []string{"Content-Type", "Location"} {
		if v := rec.Header.Get(k); v != "" {
			w.Header().Set(k, v)
		}
	}
	w.Header().Set("Idempotent-Replay", "true")
	w.WriteHeader(rec.Status)
	_, _ = w.Write(rec.Body)
}
