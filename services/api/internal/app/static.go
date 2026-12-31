package app

import (
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"
)

// mountWeb serves the built web bundle (SPA fallback) and proxies /collab to the realtime
// sidecar, so one container serves web + API on one origin. Enabled only when STATIC_DIR is set.
func mountWeb(r chi.Router, dir, sidecarURL string) {
	if u, err := url.Parse(strings.NewReplacer("ws://", "http://", "wss://", "https://").Replace(sidecarURL)); err == nil && u.Host != "" {
		proxy := httputil.NewSingleHostReverseProxy(u) // handles WebSocket upgrades
		h := http.StripPrefix("/collab", proxy)
		r.Handle("/collab", h) // what the editor opens; "/collab/*" alone does not match it
		r.Handle("/collab/*", h)
	}
	files := http.FileServer(http.Dir(dir))
	r.Get("/*", func(w http.ResponseWriter, req *http.Request) {
		// Unknown /api paths must stay 404 JSON-ish, not the SPA shell.
		if strings.HasPrefix(req.URL.Path, "/api/") {
			http.NotFound(w, req)
			return
		}
		p := filepath.Join(dir, filepath.Clean("/"+req.URL.Path))
		if st, err := os.Stat(p); err != nil || st.IsDir() {
			if strings.HasPrefix(req.URL.Path, "/assets/") { // stale hashed asset: 404, not the HTML shell
				http.NotFound(w, req)
				return
			}
			http.ServeFile(w, req, filepath.Join(dir, "index.html"))
			return
		}
		if strings.HasPrefix(req.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		files.ServeHTTP(w, req)
	})
}

// clientSidecarURL is the collab URL handed to browsers. In one-container mode the API
// proxies /collab, and the sidecar's own address is internal, so the web uses its origin.
func clientSidecarURL(sidecarURL string) string {
	if os.Getenv("STATIC_DIR") != "" {
		return ""
	}
	return sidecarURL
}

// securityHeaders stops other sites from framing the app, browsers from guessing content types and
// search engines from listing pages.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "SAMEORIGIN")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("X-Robots-Tag", "noindex, nofollow, noarchive")
		if r.Header.Get("X-Forwarded-Proto") == "https" {
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		next.ServeHTTP(w, r)
	})
}
