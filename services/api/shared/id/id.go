// Package id generates lexicographically sortable, distributed-friendly ids
// (ULID) used as primary keys across every table (blueprint §30).
package id

import (
	"crypto/rand"

	"github.com/oklog/ulid/v2"
)

// New returns a fresh ULID string, e.g. "01J9Z3M8Q0M0J8F7X3B4C5D6E7".
func New() string {
	return ulid.MustNew(ulid.Now(), rand.Reader).String()
}

// Prefixed returns a namespaced id, e.g. New("evt") -> "evt_01J9...".
func Prefixed(prefix string) string {
	return prefix + "_" + New()
}
