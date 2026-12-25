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

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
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
