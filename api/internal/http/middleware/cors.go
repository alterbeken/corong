package middleware

import (
	"fmt"
	"net/http"
	"slices"

	"github.com/alterbeken/corong/api/internal/http/problem"
)

// SameSite refuses changes that a page of another site asks for, whether or not
// a preflight stood in the way. Without it any page could use up the sign-ins of
// its visitors' address with empty requests. Clients that are not browsers send
// none of the headers it looks at. The origins are the ones CORS lets in.
func SameSite(origins []string) (func(http.Handler) http.Handler, error) {
	protection := http.NewCrossOriginProtection()
	for _, origin := range origins {
		if err := protection.AddTrustedOrigin(origin); err != nil {
			return nil, fmt.Errorf("trust origin: %w", err)
		}
	}
	protection.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		problem.Write(w, problem.New(http.StatusForbidden, "Pages of other sites may not send this."))
	}))
	return protection.Handler, nil
}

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
				h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE")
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
