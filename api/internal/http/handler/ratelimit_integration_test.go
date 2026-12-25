//go:build integration

package handler

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/http/middleware"
)

func fromAddress(peer, forwarded string) requestOption {
	return func(r *http.Request) {
		r.RemoteAddr = peer + ":4711"
		if forwarded != "" {
			r.Header.Set("X-Forwarded-For", forwarded)
		}
	}
}

func (a *testAPI) mustBeLimited(rec *httptest.ResponseRecorder, retryAfter string) {
	a.t.Helper()
	body := a.must(http.StatusTooManyRequests, rec)
	assert.EqualValues(a.t, http.StatusTooManyRequests, body["status"])
	assert.Equal(a.t, retryAfter, rec.Header().Get("Retry-After"))
	assert.Equal(a.t, "application/problem+json", rec.Header().Get("Content-Type"))
}

func TestPostgresSignInLimit(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) {
		s.rates.SignIn = 4
		s.proxies = middleware.Proxies{netip.MustParsePrefix("10.0.0.2/32")}
	})
	login := func(password string, opts ...requestOption) *httptest.ResponseRecorder {
		return a.do(http.MethodPost, "/api/v1/auth/login",
			map[string]string{"email": "sari@renovasirapi.id", "password": password}, opts...)
	}
	direct := fromAddress("203.0.113.9", "")
	a.signedIn(a.do(http.MethodPost, "/api/v1/auth/register", registration("sari@renovasirapi.id", "Renovasi Rapi"), direct))
	for range 3 {
		require.Equal(t, http.StatusUnauthorized, login("bukan ini sandinya", direct).Code)
	}

	a.mustBeLimited(login(testPassword, direct), "15")
	a.mustBeLimited(a.do(http.MethodPost, "/api/v1/auth/register", registration("budi@biliar88.id", "Biliar 88"), direct), "15")
	assert.Equal(t, 1, a.count("SELECT count(*) FROM users"))

	for i := range 10 {
		a.mustBeLimited(login(testPassword, fromAddress("203.0.113.9", fmt.Sprintf("198.51.100.%d", i))), "15")
		a.mustBeLimited(login(testPassword, fromAddress("10.0.0.2", fmt.Sprintf("198.51.100.%d, 203.0.113.9", i))), "15")
	}
	assert.Equal(t, http.StatusOK, login(testPassword, fromAddress("10.0.0.2", "203.0.113.10")).Code, "another visitor")

	a.now = a.now.Add(15 * time.Second)
	assert.Equal(t, http.StatusOK, login(testPassword, direct).Code)
	a.mustBeLimited(login(testPassword, direct), "15")
}

func TestPostgresRefreshLimit(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.rates.Refresh = 2 })
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	second := a.signedIn(a.refresh(s.refresh))
	third := a.signedIn(a.refresh(second.refresh))
	a.mustBeLimited(a.refresh(third.refresh), "30")
	a.mustBeLimited(a.do(http.MethodPost, "/api/v1/auth/logout", nil, withRefresh(third.refresh)), "30")

	a.now = a.now.Add(30 * time.Second)
	a.signedIn(a.refresh(third.refresh)) // the refused ones did not use up the token
}

func TestPostgresUserLimit(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.rates.User = 3 })
	sari := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	otherDevice := a.signedIn(a.login("sari@renovasirapi.id", testPassword))
	budi := a.register("budi@biliar88.id", "Biliar 88")

	require.Equal(t, http.StatusOK, a.get("/api/v1/me", sari.access).Code)
	require.Equal(t, http.StatusOK, a.get(leadsPath, sari.access).Code)
	require.Equal(t, http.StatusOK, a.get("/api/v1/me", otherDevice.access).Code)
	a.mustBeLimited(a.get("/api/v1/me", sari.access), "20")
	a.mustBeLimited(a.get("/api/v1/me", otherDevice.access), "20")
	a.mustBeLimited(a.post(sourcesPath, sari.access, map[string]any{"name": "Website", "kind": "website"}), "20")
	assert.Zero(t, a.count("SELECT count(*) FROM sources"))
	assert.Equal(t, http.StatusOK, a.get("/api/v1/me", budi.access).Code, "others are not affected")
}

func TestPostgresIngestLimit(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.rates.Ingest = 2 })
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	busy, quiet := a.newKey(s.access, false).key, a.newKey(s.access, false).key

	a.must(http.StatusOK, a.ingest(busy, "satu", ingestBody("WEB-1")))
	a.must(http.StatusOK, a.ingest(busy, "satu", ingestBody("WEB-1"))) // retries count too
	a.mustBeLimited(a.ingest(busy, "dua", ingestBody("WEB-2")), "30")
	assert.Equal(t, 1, a.count("SELECT count(*) FROM leads"))
	a.must(http.StatusOK, a.ingest(quiet, "dua", ingestBody("WEB-2")))

	a.now = a.now.Add(30 * time.Second)
	a.must(http.StatusOK, a.ingest(busy, "tiga", ingestBody("WEB-3")))
}

// Any page can send an empty POST without asking first. It must not use up the
// sign-ins of its visitors' address.
func TestPostgresOtherSitesDoNotUseUpTheLimit(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.rates.SignIn = 2 })
	a.register("sari@renovasirapi.id", "Renovasi Rapi")
	for range 5 {
		rec := a.do(http.MethodPost, "/api/v1/auth/login", nil, func(r *http.Request) {
			r.Header.Set("Origin", "https://jahat.example")
			r.Header.Set("Sec-Fetch-Site", "cross-site")
		})
		a.must(http.StatusForbidden, rec)
	}
	a.must(http.StatusOK, a.login("sari@renovasirapi.id", testPassword))
	a.must(http.StatusTooManyRequests, a.login("sari@renovasirapi.id", testPassword))
}

func TestPostgresOnlyIngestTakesLargeBodies(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	large := map[string]string{"name": strings.Repeat("x", 65<<10), "kind": "other"}
	a.must(http.StatusRequestEntityTooLarge, a.do(http.MethodPost, "/api/v1/sources", large, withAccess(s.access)))
}
