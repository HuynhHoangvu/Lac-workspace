// Package kv is a tiny string key/value store with TTL, backed by Redis. Used
// for transient values such as OAuth state nonces.
package kv

import (
	"context"
	"errors"
	"time"

	"github.com/redis/go-redis/v9"
)

// ErrNotFound is returned by Take when the key is absent or expired.
var ErrNotFound = errors.New("kv: not found")

type Store struct {
	rdb    *redis.Client
	prefix string
}

func New(rdb *redis.Client, prefix string) *Store { return &Store{rdb: rdb, prefix: prefix} }

func (s *Store) Put(ctx context.Context, key, val string, ttl time.Duration) error {
	return s.rdb.Set(ctx, s.prefix+key, val, ttl).Err()
}

// Take reads and deletes the key atomically.
func (s *Store) Take(ctx context.Context, key string) (string, error) {
	v, err := s.rdb.GetDel(ctx, s.prefix+key).Result()
	if errors.Is(err, redis.Nil) {
		return "", ErrNotFound
	}
	return v, err
}

// Peek reads the key without deleting it.
func (s *Store) Peek(ctx context.Context, key string) (string, error) {
	v, err := s.rdb.Get(ctx, s.prefix+key).Result()
	if errors.Is(err, redis.Nil) {
		return "", ErrNotFound
	}
	return v, err
}
