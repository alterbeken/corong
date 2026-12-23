package middleware

import (
	"mime"
	"net/http"

	"github.com/alterbeken/corong/api/internal/http/problem"
)

// JSONBody caps the request body and only lets JSON through. The type check is
// also a CSRF defense: an HTML form on another site can post text/plain or form
// data without a preflight, but not application/json.
func JSONBody(maxBytes int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// ContentLength is -1 for a chunked body, which counts as having one.
			if r.ContentLength != 0 {
				mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
				if err != nil || mediaType != "application/json" {
					problem.Write(w, problem.New(http.StatusUnsupportedMediaType, "Send the body as application/json."))
					return
				}
				r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
			}
			next.ServeHTTP(w, r)
		})
	}
}
