package middleware

import (
	"mime"
	"net/http"

	"github.com/alterbeken/corong/api/internal/http/problem"
)

// BodyRule is what a request may send.
type BodyRule struct {
	Type     string
	MaxBytes int64
}

// Body caps the request body and only lets JSON through. The type check is also
// a CSRF defense: an HTML form on another site can post text/plain or form data
// without a preflight, but not application/json.
//
// others lists the exceptions as "METHOD /path". One that takes another type than
// JSON must need an access token, which a form cannot send.
func Body(maxJSON int64, others map[string]BodyRule) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			rule, ok := others[r.Method+" "+r.URL.Path]
			if !ok {
				rule = BodyRule{"application/json", maxJSON}
			}
			// ContentLength is -1 for a chunked body, which counts as having one.
			if r.ContentLength != 0 {
				mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
				if err != nil || mediaType != rule.Type {
					problem.Write(w, problem.New(http.StatusUnsupportedMediaType, "Send the body as "+rule.Type+"."))
					return
				}
				r.Body = http.MaxBytesReader(w, r.Body, rule.MaxBytes)
			}
			next.ServeHTTP(w, r)
		})
	}
}
