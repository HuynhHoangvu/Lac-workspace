// Package internal defines the contract every feature module implements so the
// monolith stays modular: main wires modules, modules never import each other's
// sub-packages — only the exported Service interfaces (blueprint §4).
package internal

import "github.com/go-chi/chi/v5"

// Module is a self-contained feature area (iam, workspace, chat, ...).
type Module interface {
	// Name is used for logging and health reporting.
	Name() string
	// Routes mounts the module's HTTP handlers under the given router, which is
	// already scoped to /api/v1.
	Routes(r chi.Router)
}
