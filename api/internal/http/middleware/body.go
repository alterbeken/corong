package middleware

import (
	"mime"
	"net/http"

	"github.com/alterbeken/corong/api/internal/http/problem"
)

// Body caps the request body and only lets JSON through. The type check is also
// a CSRF defense: an HTML form on another site can post text/plain or form data
// without a preflight, but not application/json.
//
// uploads lists the exceptions as "METHOD /path" with their own limit. They take
// multipart/form-data, so they must need an access token, which a form cannot send.
func Body(maxJSON int64, uploads map[string]int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			want, limit := "application/json", maxJSON
			if maxUpload, ok := uploads[r.Method+" "+r.URL.Path]; ok {
				want, limit = "multipart/form-data", maxUpload
			}
			// ContentLength is -1 for a chunked body, which counts as having one.
			if r.ContentLength != 0 {
				mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
				if err != nil || mediaType != want {
					problem.Write(w, problem.New(http.StatusUnsupportedMediaType, "Send the body as "+want+"."))
					return
				}
				r.Body = http.MaxBytesReader(w, r.Body, limit)
			}
			next.ServeHTTP(w, r)
		})
	}
}
