// Package storage abstracts object storage behind a small interface so the
// backing service (MinIO now, R2/S3 later) can change without touching call
// sites (blueprint §21).
package storage

import (
	"context"
	"io"
	"time"
)

type Storage interface {
	// Put stores an object and returns its key.
	Put(ctx context.Context, key string, r io.Reader, size int64, contentType string) error
	// Get opens an object for reading.
	Get(ctx context.Context, key string) (io.ReadCloser, error)
	// SignedGetURL returns a time-limited download URL.
	SignedGetURL(ctx context.Context, key string, ttl time.Duration) (string, error)
	// SignedPutURL returns a time-limited upload URL (direct-to-storage uploads).
	SignedPutURL(ctx context.Context, key string, ttl time.Duration) (string, error)
	// Delete removes an object.
	Delete(ctx context.Context, key string) error
	// Stat reports whether the object exists and its real size (the client's claim is never trusted).
	Stat(ctx context.Context, key string) (size int64, exists bool, err error)
}
