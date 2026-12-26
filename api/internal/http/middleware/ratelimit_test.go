package middleware

import (
	"bytes"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/problem"
)

type testClock struct{ now time.Time }

func (c *testClock) read() time.Time { return c.now }

func newTestClock() *testClock {
	return &testClock{time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)}
}

func waitOf(t *testing.T, err error) time.Duration {
	t.Helper()
	var limited *domain.RateLimitError
	require.ErrorAs(t, err, &limited)
	return limited.Wait
}

func TestLimiter(t *testing.T) {
	clock := newTestClock()
	l := newLimiter(4, clock.read)

	for range 4 {
		require.NoError(t, l.take("a"))
	}
	assert.Equal(t, 15*time.Second, waitOf(t, l.take("a")), "one of four per minute comes back every 15 seconds")
	assert.NoError(t, l.take("b"), "others are not affected")

	clock.now = clock.now.Add(10 * time.Second)
	assert.InDelta(t, 5, waitOf(t, l.take("a")).Seconds(), 0.001, "a refused request costs nothing")
	clock.now = clock.now.Add(5 * time.Second)
	assert.NoError(t, l.take("a"))
	assert.Error(t, l.take("a"))

	clock.now = clock.now.Add(time.Hour)
	for range 4 {
		require.NoError(t, l.take("a"), "an hour does not save up more than a minute")
	}
	assert.Error(t, l.take("a"))
}

func TestLimiterAtOnce(t *testing.T) {
	l := newLimiter(50, newTestClock().read)
	var allowed atomic.Int32
	var wg sync.WaitGroup
	for range 200 {
		wg.Go(func() {
			if l.take("a") == nil {
				allowed.Add(1)
			}
		})
	}
	wg.Wait()
	assert.EqualValues(t, 50, allowed.Load())
}

func TestLimiterForgets(t *testing.T) {
	clock := newTestClock()
	l := newLimiter(2, clock.read)
	for i := range maxBuckets + 10 {
		require.NoError(t, l.take(fmt.Sprint(i)))
	}
	assert.Len(t, l.buckets, maxBuckets, "many addresses cannot fill the memory")

	clock.now = clock.now.Add(time.Minute)
	require.NoError(t, l.take("later"))
	assert.Len(t, l.buckets, 1, "full buckets are dropped")
}

func TestLimitsByAddress(t *testing.T) {
	const login, refresh = "POST /api/v1/auth/login", "POST /api/v1/auth/refresh"
	var logs bytes.Buffer
	limits := NewLimits(RateLimits{SignIn: 1, Refresh: 2, Ingest: 1, User: 1},
		Proxies{netip.MustParsePrefix("10.0.0.2/32")}, newTestClock().read, slog.New(slog.NewTextHandler(&logs, nil)))
	from := func(peer, forwarded string) *http.Request {
		r := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/", nil)
		r.RemoteAddr = peer + ":4711"
		if forwarded != "" {
			r.Header.Set("X-Forwarded-For", forwarded)
		}
		return r
	}

	require.NoError(t, limits.takePublic(login, from("203.0.113.9", "")))
	assert.Error(t, limits.takePublic("POST /api/v1/auth/register", from("203.0.113.9", "")), "both count together")
	assert.Error(t, limits.takePublic("POST /api/v1/something/new", from("203.0.113.9", "")), "strict unless listed")
	assert.NoError(t, limits.takePublic(refresh, from("203.0.113.9", "")), "refreshing has its own limit")
	for range 5 {
		assert.NoError(t, limits.takePublic("GET /healthz", from("203.0.113.9", "")))
	}

	assert.Empty(t, logs.String())
	for i := range 3 {
		assert.Error(t, limits.takePublic(login, from("203.0.113.9", fmt.Sprintf("198.51.100.%d", i))), "a made-up address")
	}
	assert.Equal(t, 1, strings.Count(logs.String(), "TRUSTED_PROXIES"), "the warning comes once")

	assert.Error(t, limits.takePublic(login, from("10.0.0.2", "198.51.100.1, 203.0.113.9")), "the same client through the proxy")
	assert.NoError(t, limits.takePublic(login, from("10.0.0.2", "203.0.113.10")), "another one through the proxy")

	require.NoError(t, limits.takePublic(login, from("[2001:db8:1:2::1]", "")))
	assert.Error(t, limits.takePublic(login, from("[2001:db8:1:2:3:4:5:6]", "")), "the same /64")
	assert.NoError(t, limits.takePublic(login, from("[2001:db8:1:3::1]", "")), "the next /64")
}

func TestLimitsForUsers(t *testing.T) {
	const invite = "POST /api/v1/org/invites"
	limits := NewLimits(RateLimits{SignIn: 1, Refresh: 1, Ingest: 1, User: 4, Invite: 2}, nil, newTestClock().read, slog.New(slog.DiscardHandler))
	sari, budi := domain.UserID(uuid.New()), domain.UserID(uuid.New())

	from := func(address string) *http.Request {
		r := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/", nil)
		r.RemoteAddr = address + ":40000"
		return r
	}
	home, office := from("203.0.113.9"), from("203.0.113.10")

	require.NoError(t, limits.takeUser(invite, sari, home))
	require.NoError(t, limits.takeUser(invite, sari, home))
	assert.Error(t, limits.takeUser(invite, sari, office), "the same user from elsewhere")
	assert.Error(t, limits.takeUser(invite, budi, home), "another account at the same address")
	assert.NoError(t, limits.takeUser(invite, budi, office), "someone else")
	for range 2 {
		assert.NoError(t, limits.takeUser("GET /api/v1/org/invites", sari, home), "looking is not inviting")
	}
	assert.Error(t, limits.takeUser("GET /api/v1/org/invites", sari, home), "invites count as requests too")
}

// Everyone who tries the demo is the same user.
func TestLimitsOfASharedAccount(t *testing.T) {
	limits := NewLimits(RateLimits{User: 3, Export: 1}, nil, newTestClock().read, slog.New(slog.DiscardHandler))
	demo := domain.UserID(uuid.New())
	from := func(address string) *http.Request {
		r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/", nil)
		r.RemoteAddr = address
		return r
	}
	greedy, other := from("203.0.113.9:40000"), from("203.0.113.10:40000")

	require.NoError(t, limits.takeUser(exportRoute, demo, greedy))
	assert.Error(t, limits.takeUser(exportRoute, demo, greedy))
	require.NoError(t, limits.takeUser("GET /api/v1/leads", demo, greedy))
	assert.Error(t, limits.takeUser("GET /api/v1/leads", demo, greedy))
	assert.NoError(t, limits.takeUser(exportRoute, demo, other))
	assert.NoError(t, limits.takeUser("GET /api/v1/leads", demo, other))
}

// One customer has a whole /64, so changing the address within it gives nothing.
func TestLimitsForUsersWithIPv6(t *testing.T) {
	const invite = "POST /api/v1/org/invites"
	limits := NewLimits(RateLimits{User: 3, Export: 1, Invite: 1}, nil, newTestClock().read, slog.New(slog.DiscardHandler))
	sari := domain.UserID(uuid.New())
	from := func(address string) *http.Request {
		r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/", nil)
		r.RemoteAddr = address
		return r
	}
	first, sameBlock, nextBlock := from("[2001:db8:1:2::1]:40000"), from("[2001:db8:1:2:3:4:5:6]:40001"), from("[2001:db8:1:3::1]:40000")

	require.NoError(t, limits.takeUser(exportRoute, sari, first))
	assert.Error(t, limits.takeUser(exportRoute, sari, sameBlock))
	require.NoError(t, limits.takeUser(invite, sari, sameBlock))
	assert.Error(t, limits.takeUser("GET /api/v1/leads", sari, first), "three requests of one block")
	assert.NoError(t, limits.takeUser(exportRoute, sari, nextBlock))
	assert.Error(t, limits.takeUser(invite, sari, nextBlock), "invites are for the user, wherever they are")
}

func TestLimitForExports(t *testing.T) {
	limits := NewLimits(RateLimits{User: 10, Export: 2}, nil, newTestClock().read, slog.New(slog.DiscardHandler))
	sari, budi := domain.UserID(uuid.New()), domain.UserID(uuid.New())
	r := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/", nil)

	require.NoError(t, limits.takeUser(exportRoute, sari, r))
	require.NoError(t, limits.takeUser(exportRoute, sari, r))
	assert.Equal(t, 30*time.Second, waitOf(t, limits.takeUser(exportRoute, sari, r)))
	assert.NoError(t, limits.takeUser("GET /api/v1/leads", sari, r), "the list goes on")
	assert.NoError(t, limits.takeUser(exportRoute, budi, r))
}

func TestLimitForRecipients(t *testing.T) {
	clock := newTestClock()
	limits := NewLimits(RateLimits{}, nil, clock.read, slog.New(slog.DiscardHandler))
	for range invitesPerRecipient {
		require.NoError(t, limits.TakeRecipient("dewi@renovasirapi.id"))
	}
	var limited *domain.RateLimitError
	require.ErrorAs(t, limits.TakeRecipient("Dewi@RenovasiRapi.id"), &limited)
	assert.Equal(t, 12*time.Minute, limited.Wait)
	assert.NoError(t, limits.TakeRecipient("budi@renovasirapi.id"))
}

func TestLimiterOfOne(t *testing.T) {
	clock := newTestClock()
	l := newLimiter(1, clock.read)

	require.NoError(t, l.take("a"))
	assert.Equal(t, time.Minute, waitOf(t, l.take("a")))
	clock.now = clock.now.Add(59 * time.Second)
	assert.InDelta(t, 1, waitOf(t, l.take("a")).Seconds(), 0.001)
	clock.now = clock.now.Add(time.Second)
	assert.NoError(t, l.take("a"))
	assert.Error(t, l.take("a"))
}

func TestLimiterInTheFirstMinute(t *testing.T) {
	clock := newTestClock()
	l := newLimiter(10, clock.read)
	allowed := 0
	for range 602 { // ten times a second, until just after the minute
		if l.take("a") == nil {
			allowed++
		}
		clock.now = clock.now.Add(100 * time.Millisecond)
	}
	assert.Equal(t, 20, allowed, "the full bucket and what came back since")
}

// A time server can set the clock back.
func TestLimiterWhenTheClockGoesBack(t *testing.T) {
	clock := newTestClock()
	l := newLimiter(4, clock.read)
	for range 3 {
		require.NoError(t, l.take("a"))
	}

	clock.now = clock.now.Add(-time.Hour)
	require.NoError(t, l.take("a"), "what was left is still there")
	assert.Equal(t, 15*time.Second, waitOf(t, l.take("a")), "nobody waits for the hour to come back")
	clock.now = clock.now.Add(15 * time.Second)
	assert.NoError(t, l.take("a"))
	assert.Error(t, l.take("a"))
}

// Whoever waits as long as Retry-After says gets in, and it never says more than
// needed.
func TestRetryAfterIsEnough(t *testing.T) {
	for perMinute := 1; perMinute <= 600; perMinute++ {
		for _, early := range []time.Duration{0, time.Nanosecond, 333 * time.Millisecond, time.Second, 7 * time.Second} {
			clock := newTestClock()
			l := newLimiter(perMinute, clock.read)
			for range perMinute {
				require.NoError(t, l.take("a"))
			}
			clock.now = clock.now.Add(early)
			err := l.take("a")
			if err == nil {
				continue // one was back already
			}
			p, _ := problem.FromError(err)
			require.Positive(t, p.RetryAfter, "%d per minute, after %s", perMinute, early)
			most := (60 + perMinute - 1) / perMinute
			require.LessOrEqual(t, p.RetryAfter, most, "%d per minute, after %s", perMinute, early)

			clock.now = clock.now.Add(time.Duration(p.RetryAfter) * time.Second)
			require.NoError(t, l.take("a"), "%d per minute, after %s and %d seconds", perMinute, early, p.RetryAfter)
		}
	}
}

func TestLimitsByUnusualAddress(t *testing.T) {
	const login = "POST /api/v1/auth/login"
	limits := NewLimits(RateLimits{SignIn: 1, Refresh: 1, Ingest: 1, User: 1}, nil, newTestClock().read, slog.New(slog.DiscardHandler))
	take := func(peer string) error {
		r := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/", nil)
		r.RemoteAddr = peer
		return limits.takePublic(login, r)
	}

	require.NoError(t, take("[::ffff:203.0.113.9]:4711"))
	assert.NoError(t, take("[::ffff:203.0.113.10]:4711"), "IPv4 written as IPv6 is not one big /64")
	assert.Error(t, take("203.0.113.9:4712"), "the same client, written the usual way and from another port")

	require.NoError(t, take("[fe80::1%eth0]:4711"))
	assert.Error(t, take("[fe80::1%eth1]:4711"), "a zone does not make another client")

	require.NoError(t, take("@"), "a socket without an address")
	assert.Error(t, take(""), "nor does having none")
}
