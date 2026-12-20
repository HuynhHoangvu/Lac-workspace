// Package ratelimit is a small fixed-window limiter backed by Redis, used to
// throttle auth endpoints (blueprint §37).
package ratelimit

import (
	"context"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/lark-platform/api/shared/apperr"
)

type Limiter struct{ rdb *redis.Client }

func New(rdb *redis.Client) *Limiter { return &Limiter{rdb: rdb} }

// Count reads the current value without changing it.
func (l *Limiter) Count(ctx context.Context, key string) int64 {
	n, _ := l.rdb.Get(ctx, "rl:"+key).Int64()
	return n
}

// Reset forgets the key.
func (l *Limiter) Reset(ctx context.Context, key string) { l.rdb.Del(ctx, "rl:"+key) }

// Allow increments the counter for key and returns apperr.RateLimited once it
// exceeds limit within window. Redis errors fail open (return nil).
func (l *Limiter) Allow(ctx context.Context, key string, limit int64, window time.Duration) error {
	rkey := "rl:" + key
	n, err := l.rdb.Incr(ctx, rkey).Result()
	if err != nil {
		return nil // fail open — don't lock users out on a cache blip
	}
	if n == 1 {
		l.rdb.Expire(ctx, rkey, window)
	}
	if n > limit {
		return apperr.RateLimited
	}
	return nil
}
