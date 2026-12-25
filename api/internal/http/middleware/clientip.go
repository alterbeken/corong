package middleware

import (
	"net/http"
	"net/netip"
	"strings"
)

// Proxies are the addresses that may say in X-Forwarded-For who they speak for.
type Proxies []netip.Prefix

// ClientIP is the address of the connection, unless that is a trusted proxy.
// Every proxy adds its peer at the end of X-Forwarded-For, so the list is read
// from there, and only up to the first address that is not trusted. What stands
// before it was sent by that client and can be made up.
func (p Proxies) ClientIP(r *http.Request) netip.Addr {
	peer, _ := netip.ParseAddrPort(r.RemoteAddr)
	client := plain(peer.Addr())
	rest := strings.Join(r.Header.Values("X-Forwarded-For"), ",")
	for rest != "" && p.contain(client) {
		i := strings.LastIndexByte(rest, ',')
		entry := strings.TrimSpace(rest[i+1:])
		hop, err := netip.ParseAddr(entry)
		if err != nil {
			// Some load balancers add the port.
			withPort, err := netip.ParseAddrPort(entry)
			if err != nil {
				break
			}
			hop = withPort.Addr()
		}
		client, rest = plain(hop), rest[:max(i, 0)]
	}
	return client
}

func (p Proxies) contain(addr netip.Addr) bool {
	for _, prefix := range p {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

// plain turns ::ffff:192.0.2.1 into 192.0.2.1, so one client has one address.
func plain(addr netip.Addr) netip.Addr { return addr.Unmap().WithZone("") }
