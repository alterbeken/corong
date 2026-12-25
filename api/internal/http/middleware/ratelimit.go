package middleware

import (
	"log/slog"
	"net/http"
	"net/netip"
	"sync"
	"time"

	"github.com/alterbeken/corong/api/internal/domain"
)

// A full bucket and no bucket are the same, and every bucket is full again after
// this long.
const refillTime = time.Minute

// About 10 MB. Beyond it a bucket is dropped for every new one, which gives
// someone a fresh start. Refusing newcomers instead would let one attacker with
// many addresses lock everybody out.
const maxBuckets = 100_000

type bucket struct {
	tokens float64
	at     time.Time
}

// limiter gives every key a bucket of perMinute requests that fills up again
// evenly over a minute. It only knows the requests of its own process.
type limiter struct {
	perMinute float64
	now       func() time.Time

	mu      sync.Mutex
	buckets map[string]bucket
	swept   time.Time
}

func newLimiter(perMinute int, now func() time.Time) *limiter {
	return &limiter{perMinute: float64(perMinute), now: now, buckets: map[string]bucket{}, swept: now()}
}

// take uses up one request of key, or returns a RateLimitError.
func (l *limiter) take(key string) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	b, known := l.buckets[key]
	if !known {
		l.makeRoom(now)
		b = bucket{tokens: l.perMinute, at: now}
	}
	refilled := now.Sub(b.at).Minutes() * l.perMinute
	b.tokens = min(l.perMinute, b.tokens+max(0, refilled))
	b.at = now
	// Adding up fractions can end a hair below a whole request.
	if b.tokens < 1-1e-9 {
		l.buckets[key] = b
		return &domain.RateLimitError{Wait: time.Duration((1 - b.tokens) / l.perMinute * float64(time.Minute))}
	}
	b.tokens--
	l.buckets[key] = b
	return nil
}

func (l *limiter) makeRoom(now time.Time) {
	if now.Sub(l.swept) >= refillTime {
		l.swept = now
		for key, b := range l.buckets {
			if now.Sub(b.at) >= refillTime {
				delete(l.buckets, key)
			}
		}
	}
	if len(l.buckets) >= maxBuckets {
		for key := range l.buckets {
			delete(l.buckets, key)
			break
		}
	}
}

// RateLimits says how many requests per minute are allowed.
type RateLimits struct {
	// SignIn counts sign-ins, registrations and accepted invites of one address
	// together.
	SignIn int
	// Refresh counts refreshes and sign-outs of one address. Every page that is
	// loaded needs one, and a whole office can share an address.
	Refresh int
	// Ingest is for each API key and User for each signed-in user.
	Ingest int
	User   int
	// Invite is for each signed-in user, on top of User.
	Invite int
}

// Limits keeps count of the requests.
type Limits struct {
	signIn, refresh, ingest, user, invite *limiter

	proxies Proxies
	logger  *slog.Logger
	warn    sync.Once
}

func NewLimits(rates RateLimits, proxies Proxies, now func() time.Time, logger *slog.Logger) *Limits {
	return &Limits{
		signIn: newLimiter(rates.SignIn, now), refresh: newLimiter(rates.Refresh, now),
		ingest: newLimiter(rates.Ingest, now), user: newLimiter(rates.User, now),
		invite:  newLimiter(rates.Invite, now),
		proxies: proxies, logger: logger,
	}
}

// takePublic counts a request nobody has to sign in for. A new public route gets
// the strict limit unless it is listed here.
func (l *Limits) takePublic(route string, r *http.Request) error {
	switch route {
	case "GET /healthz", "GET /readyz":
		return nil
	case "POST /api/v1/auth/refresh", "POST /api/v1/auth/logout":
		return l.refresh.take(l.address(r))
	default:
		return l.signIn.take(l.address(r))
	}
}

// takeUser counts a request of a signed-in user. An invite is an email to someone
// who did not ask for it, so there are fewer of those.
func (l *Limits) takeUser(route string, id domain.UserID) error {
	if err := l.user.take(id.String()); err != nil {
		return err
	}
	if route == "POST /api/v1/org/invites" {
		return l.invite.take(id.String())
	}
	return nil
}

// address is the key for the client's address. Providers hand out IPv6 addresses
// in blocks of at least a /64, so the whole block counts as one client.
func (l *Limits) address(r *http.Request) string {
	client := l.proxies.ClientIP(r)
	if r.Header.Get("X-Forwarded-For") != "" {
		if peer, _ := netip.ParseAddrPort(r.RemoteAddr); !l.proxies.contain(plain(peer.Addr())) {
			// If this is the proxy in front of the API, all visitors share one limit.
			l.warn.Do(func() {
				l.logger.WarnContext(r.Context(), "ignoring X-Forwarded-For, the sender is not in TRUSTED_PROXIES",
					slog.String("sender", peer.Addr().String()))
			})
		}
	}
	if client.Is6() {
		block, _ := client.Prefix(64)
		return block.String()
	}
	return client.String()
}
