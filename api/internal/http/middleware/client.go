package middleware

import (
	"context"
	"net/http"
	"strings"
)

const maxUserAgentLen = 255

type userAgentKey struct{}

// UserAgent keeps the client's User-Agent for the session list. The header can
// hold any bytes, so it is cut and cleaned before it gets near the database.
func UserAgent(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ua := r.UserAgent()
		if len(ua) > maxUserAgentLen {
			ua = ua[:maxUserAgentLen]
		}
		ua = strings.ToValidUTF8(ua, "")
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userAgentKey{}, ua)))
	})
}

func UserAgentFrom(ctx context.Context) string {
	ua, _ := ctx.Value(userAgentKey{}).(string)
	return ua
}

// ResponseHeaders keeps tokens and tenant data out of browser and proxy caches,
// and stops browsers from taking an answer for something else than it says.
func ResponseHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}
