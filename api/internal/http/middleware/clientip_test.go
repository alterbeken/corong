package middleware

import (
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestClientIP(t *testing.T) {
	proxies := Proxies{netip.MustParsePrefix("10.0.0.0/8"), netip.MustParsePrefix("fd00::/8")}

	tests := []struct {
		name, peer string
		forwarded  []string
		want       string
	}{
		{"no proxy", "203.0.113.9:4711", nil, "203.0.113.9"},
		{"a client that names another address", "203.0.113.9:4711", []string{"198.51.100.1"}, "203.0.113.9"},
		{"a client that claims to be a proxy", "203.0.113.9:4711", []string{"198.51.100.1, 10.0.0.2"}, "203.0.113.9"},
		{"through a proxy", "10.0.0.2:4711", []string{"203.0.113.9"}, "203.0.113.9"},
		{"through a proxy, with a made-up address before it", "10.0.0.2:4711", []string{"198.51.100.1, 203.0.113.9"}, "203.0.113.9"},
		{"through a proxy, with a made-up header before it", "10.0.0.2:4711", []string{"198.51.100.1", "203.0.113.9"}, "203.0.113.9"},
		{"through a proxy, with a made-up proxy before it", "10.0.0.2:4711", []string{"198.51.100.1, 10.9.9.9, 203.0.113.9"}, "203.0.113.9"},
		{"through two proxies", "10.0.0.2:4711", []string{"198.51.100.1, 203.0.113.9, 10.0.0.3"}, "203.0.113.9"},
		{"a proxy that says nothing", "10.0.0.2:4711", nil, "10.0.0.2"},
		{"a proxy that says nonsense", "10.0.0.2:4711", []string{"203.0.113.9, unknown"}, "10.0.0.2"},
		{"only proxies", "10.0.0.2:4711", []string{"10.0.0.4, 10.0.0.3"}, "10.0.0.4"},
		{"a proxy that names the port", "10.0.0.2:4711", []string{"198.51.100.1, 203.0.113.9:4711"}, "203.0.113.9"},
		{"a proxy that names the port of IPv6", "10.0.0.2:4711", []string{"[2001:db8::9]:4711"}, "2001:db8::9"},
		{"IPv6", "[fd00::2]:4711", []string{"2001:db8::9"}, "2001:db8::9"},
		{"IPv4 written as IPv6", "[::ffff:10.0.0.2]:4711", []string{"::ffff:203.0.113.9"}, "203.0.113.9"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/", nil)
			r.RemoteAddr = tt.peer
			for _, value := range tt.forwarded {
				r.Header.Add("X-Forwarded-For", value)
			}
			assert.Equal(t, tt.want, proxies.ClientIP(r).String())
			if len(tt.forwarded) > 0 {
				peer := netip.MustParseAddrPort(tt.peer).Addr().Unmap()
				assert.Equal(t, peer, Proxies(nil).ClientIP(r), "nobody is trusted unless configured")
			}
		})
	}
}

func TestClientIPWithZones(t *testing.T) {
	proxies := Proxies{netip.MustParsePrefix("fe80::/10")}
	r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/", nil)
	r.RemoteAddr = "[fe80::2%eth0]:4711"
	r.Header.Set("X-Forwarded-For", "2001:db8::9, fe80::3%eth1")
	assert.Equal(t, "2001:db8::9", proxies.ClientIP(r).String(), "the range counts on every interface")
}
