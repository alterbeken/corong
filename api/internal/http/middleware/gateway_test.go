package middleware

import (
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestGateway(t *testing.T) {
	secret := strings.Repeat("p", 32)
	const render = "10.16.0.4:4711"

	tests := []struct {
		name, path string
		headers    map[string]string
		// The client the API sees, empty if the request is refused.
		client string
	}{
		{"the proxy", "/api/v1/me", map[string]string{ProxySecretHeader: secret, ClientIPHeader: "203.0.113.9"}, "203.0.113.9"},
		{"the proxy for a client on IPv6", "/api/v1/me", map[string]string{ProxySecretHeader: secret, ClientIPHeader: "2001:db8::9"}, "2001:db8::9"},
		{
			"a client that made up a header the proxy did not remove", "/api/v1/me",
			map[string]string{ProxySecretHeader: secret, ClientIPHeader: "203.0.113.9", "X-Forwarded-For": "198.51.100.1"}, "203.0.113.9",
		},
		{"nobody in particular", "/api/v1/me", nil, ""},
		{"a made-up client", "/api/v1/me", map[string]string{ClientIPHeader: "203.0.113.9"}, ""},
		{"a made-up X-Forwarded-For", "/api/v1/me", map[string]string{"X-Forwarded-For": "203.0.113.9"}, ""},
		{"a wrong secret", "/api/v1/me", map[string]string{ProxySecretHeader: secret + "p", ClientIPHeader: "203.0.113.9"}, ""},
		{"an empty secret", "/api/v1/me", map[string]string{ProxySecretHeader: "", ClientIPHeader: "203.0.113.9"}, ""},
		{"a proxy that does not know the client", "/api/v1/me", map[string]string{ProxySecretHeader: secret}, ""},
		{"a proxy that says nonsense", "/api/v1/me", map[string]string{ProxySecretHeader: secret, ClientIPHeader: "unknown"}, ""},
		{"the database check", "/readyz", nil, ""},
		{"the health check of the host", "/healthz", nil, "10.16.0.4"},
		{"a health check that names a client", "/healthz", map[string]string{ClientIPHeader: "203.0.113.9"}, "10.16.0.4"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var seen *http.Request
			h := Gateway([]byte(secret))(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { seen = r }))
			r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, tt.path, nil)
			r.RemoteAddr = render
			for name, value := range tt.headers {
				r.Header.Set(name, value)
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, r)

			if tt.client == "" {
				assert.Nil(t, seen)
				assert.Equal(t, http.StatusForbidden, rec.Code)
				assert.Equal(t, "application/problem+json", rec.Header().Get("Content-Type"))
				return
			}
			assert.Equal(t, tt.client, Proxies(nil).ClientIP(seen).String())
			trusting := Proxies{netip.MustParsePrefix("10.0.0.0/8"), netip.MustParsePrefix("203.0.113.0/24")}
			assert.Equal(t, tt.client, trusting.ClientIP(seen).String(), "nothing is left that could name someone else")
			assert.Empty(t, seen.Header.Get(ProxySecretHeader))
		})
	}
}

func TestGatewayWithoutASecret(t *testing.T) {
	reached := false
	h := Gateway(nil)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { reached = true }))
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/v1/me", nil))
	assert.True(t, reached)
}
