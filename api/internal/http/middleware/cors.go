package middleware

import (
	"net/http"
	"slices"
)

// CORS lets web pages of other origins use the API with an access token. There
// are none unless configured, because the web app is served from the same origin.
//
// Access-Control-Allow-Credentials is left out on purpose, so browsers keep the
// refresh cookie out of these requests. X-Corong-Client is not in the list of
// headers for the same reason: refresh and sign-out stay out of reach.
func CORS(origins []string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if len(origins) == 0 {
			return next
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			h.Add("Vary", "Origin")
			origin := r.Header.Get("Origin")
			if !slices.Contains(origins, origin) {
				next.ServeHTTP(w, r)
				return
			}
			h.Set("Access-Control-Allow-Origin", origin)
			if r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
				h.Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE")
				h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, "+SessionHeader)
				h.Set("Access-Control-Max-Age", "600")
				w.WriteHeader(http.StatusNoContent)
				return
			}
			h.Set("Access-Control-Expose-Headers", "Retry-After, "+RequestIDHeader)
			next.ServeHTTP(w, r)
		})
	}
}
