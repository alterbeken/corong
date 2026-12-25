package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSameSite(t *testing.T) {
	const friend = "https://laporan.example"
	protect, err := SameSite([]string{friend})
	require.NoError(t, err)
	reached := false
	h := protect(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { reached = true }))

	for _, tt := range []struct {
		name, method, origin, site string
		allowed                    bool
	}{
		{"the app", http.MethodPost, "https://corong.example", "same-origin", true},
		{"the app in an old browser", http.MethodPost, "https://corong.example", "", true},
		{"not a browser", http.MethodPost, "", "", true},
		{"another site", http.MethodPost, "https://jahat.example", "cross-site", false},
		{"another site in an old browser", http.MethodPost, "https://jahat.example", "", false},
		{"a sibling subdomain", http.MethodPost, "https://jahat.corong.example", "same-site", false},
		{"a page without an origin", http.MethodPost, "null", "cross-site", false},
		{"an origin on the list", http.MethodPost, friend, "cross-site", true},
		{"reading changes nothing", http.MethodGet, "https://jahat.example", "cross-site", true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			reached = false
			req := httptest.NewRequestWithContext(t.Context(), tt.method, "https://corong.example/api/v1/auth/login", nil)
			if tt.origin != "" {
				req.Header.Set("Origin", tt.origin)
			}
			if tt.site != "" {
				req.Header.Set("Sec-Fetch-Site", tt.site)
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			assert.Equal(t, tt.allowed, reached)
			if !tt.allowed {
				assert.Equal(t, http.StatusForbidden, rec.Code)
				assert.Equal(t, "application/problem+json", rec.Header().Get("Content-Type"))
			}
		})
	}
}
