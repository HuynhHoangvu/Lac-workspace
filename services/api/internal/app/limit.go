package app

import "net/http"

// maxRequestBody caps every API request body. Files never pass through the API (clients upload to
// storage with presigned URLs), so JSON bodies are small; several handlers read r.Body without
// their own limit, and without this one authenticated request could exhaust server memory.
const maxRequestBody = 4 << 20

func limitBody(n int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Body != nil {
				r.Body = http.MaxBytesReader(w, r.Body, n)
			}
			next.ServeHTTP(w, r)
		})
	}
}
