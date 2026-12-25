package middleware

import (
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
	"net/netip"

	"github.com/alterbeken/corong/api/internal/http/problem"
)

// What the proxy in front of the API sends with every request. web/worker/proxy.ts
// has the same names.
const (
	ProxySecretHeader = "X-Corong-Proxy-Secret" //nolint:gosec // the name of the header
	ClientIPHeader    = "X-Corong-Client-IP"
)

// Gateway only lets requests through that come from the proxy which knows the
// secret. It is for a host where the API has a public address of its own: there
// X-Forwarded-For cannot be trusted by the address of the sender, since everybody
// arrives through the same machines.
//
// The proxy says who the client is, and from here on the request looks as if that
// client had connected directly. Without a secret nothing changes. The host has to
// reach /healthz by itself.
func Gateway(secret []byte) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if len(secret) == 0 {
			return next
		}
		want := sha256.Sum256(secret)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/healthz" {
				next.ServeHTTP(w, r)
				return
			}
			got := sha256.Sum256([]byte(r.Header.Get(ProxySecretHeader)))
			client, err := netip.ParseAddr(r.Header.Get(ClientIPHeader))
			if subtle.ConstantTimeCompare(got[:], want[:]) != 1 || err != nil {
				problem.Write(w, problem.New(http.StatusForbidden, "The API only answers through its web address."))
				return
			}
			r = r.Clone(r.Context())
			r.RemoteAddr = netip.AddrPortFrom(client, 0).String()
			r.Header.Del(ProxySecretHeader)
			r.Header.Del(ClientIPHeader)
			r.Header.Del("X-Forwarded-For")
			next.ServeHTTP(w, r)
		})
	}
}
