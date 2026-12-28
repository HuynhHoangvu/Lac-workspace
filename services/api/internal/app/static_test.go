package app

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

// The editor opens /collab without a trailing slash; it must reach the sidecar, not the web shell.
func TestCollabReachesSidecar(t *testing.T) {
	side := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "sidecar") }))
	defer side.Close()
	r := chi.NewRouter()
	mountWeb(r, t.TempDir(), side.URL)
	for _, p := range []string{"/collab", "/collab/", "/collab/x"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, p, nil))
		if w.Body.String() != "sidecar" {
			t.Errorf("%s was answered by something else: %d %q", p, w.Code, w.Body.String())
		}
	}
}
