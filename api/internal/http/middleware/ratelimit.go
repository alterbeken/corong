package middleware

import (
	"log/slog"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/alterbeken/corong/api/internal/domain"
)

// One address gets this many invites an hour, whoever sends them. Anyone can
// register and invite, so the limit for senders does not protect a stranger.
const invitesPerRecipient = 5

// About 10 MB. Beyond it a bucket is dropped for every new one, which gives
// someone a fresh start. Refusing newcomers instead would let one attacker with
// many addresses lock everybody out.
const maxBuckets = 100_000

type bucket struct {
	tokens float64
	at     time.Time
}

// limiter gives every key a bucket of size requests that fills up again evenly
// over the period. A full bucket and no bucket are the same, so one that was not
// used for a period can go. It only knows the requests of its own process.
type limiter struct {
	size   float64
	period time.Duration
	now    func() time.Time

	mu      sync.Mutex
	buckets map[string]bucket
	swept   time.Time
}

func newLimiter(perMinute int, now func() time.Time) *limiter {
	return newLimiterPer(time.Minute, perMinute, now)
}

func newLimiterPer(period time.Duration, size int, now func() time.Time) *limiter {
	return &limiter{size: float64(size), period: period, now: now, buckets: map[string]bucket{}, swept: now()}
}

// take uses up one request of key, or returns a RateLimitError.
func (l *limiter) take(key string) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	b, known := l.buckets[key]
	if !known {
		l.makeRoom(now)
		b = bucket{tokens: l.size, at: now}
	}
	refilled := now.Sub(b.at).Seconds() / l.period.Seconds() * l.size
	b.tokens = min(l.size, b.tokens+max(0, refilled))
	b.at = now
	// Adding up fractions can end a hair below a whole request.
	if b.tokens < 1-1e-9 {
		l.buckets[key] = b
		return &domain.RateLimitError{Wait: time.Duration((1 - b.tokens) / l.size * float64(l.period))}
	}
	b.tokens--
	l.buckets[key] = b
	return nil
}

func (l *limiter) makeRoom(now time.Time) {
	if now.Sub(l.swept) >= l.period {
		l.swept = now
		for key, b := range l.buckets {
			if now.Sub(b.at) >= l.period {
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

const exportRoute = "GET /api/v1/leads/export.csv"

// RateLimits says how many requests per minute are allowed.
type RateLimits struct {
	// SignIn counts sign-ins, registrations and accepted invites of one address
	// together.
	SignIn int
	// Refresh counts refreshes and sign-outs of one address. Every page that is
	// loaded needs one, and a whole office can share an address.
	Refresh int
	// Ingest is for each API key and User for each signed-in user at one address.
	Ingest int
	User   int
	// Invite is for each signed-in user and for each address, on top of User.
	Invite int
	// Export is counted like User, on top of it.
	Export int
}

// Limits keeps count of the requests.
type Limits struct {
	signIn, refresh, ingest, user, invite, recipient, export *limiter

	proxies Proxies
	logger  *slog.Logger
	warn    sync.Once
}

func NewLimits(rates RateLimits, proxies Proxies, now func() time.Time, logger *slog.Logger) *Limits {
	return &Limits{
		signIn: newLimiter(rates.SignIn, now), refresh: newLimiter(rates.Refresh, now),
		ingest: newLimiter(rates.Ingest, now), user: newLimiter(rates.User, now),
		invite: newLimiter(rates.Invite, now), recipient: newLimiterPer(time.Hour, invitesPerRecipient, now),
		export:  newLimiter(rates.Export, now),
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

// takeUser counts a request of a signed-in user. Each address has a count of its
// own, because everyone who tries the demo uses the same account, and one of them
// could otherwise lock out the rest. An invite is an email to someone who did not
// ask for it, so there are fewer of those, and moving to another address does not
// give anyone more. They count for the address too, because one person can register
// many accounts. An export reads up to thousands of leads at once.
func (l *Limits) takeUser(route string, id domain.UserID, r *http.Request) error {
	visitor := id.String() + " " + l.address(r)
	if err := l.user.take(visitor); err != nil {
		return err
	}
	switch route {
	case "POST /api/v1/org/invites":
		if err := l.invite.take(id.String()); err != nil {
			return err
		}
		return l.invite.take(l.address(r))
	case exportRoute:
		return l.export.take(visitor)
	}
	return nil
}

// TakeRecipient counts an invite to an email address.
func (l *Limits) TakeRecipient(email string) error {
	return l.recipient.take(strings.ToLower(email))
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
