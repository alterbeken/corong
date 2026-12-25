//go:build integration

package handler

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPostgresRefreshRotates(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	first := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	a.now = a.now.Add(24 * time.Hour)
	second := a.signedIn(a.refresh(first.refresh))
	assert.NotEqual(t, first.refresh.Value, second.refresh.Value)
	assert.Equal(t, 29*24*60*60, second.refresh.MaxAge, "refreshing must not extend the session")

	third := a.signedIn(a.refresh(second.refresh))

	t.Run("the session ends 30 days after the login", func(t *testing.T) {
		a.now = a.now.Add(29 * 24 * time.Hour)
		assert.Equal(t, http.StatusUnauthorized, a.refresh(third.refresh).Code)
	})
}

func TestPostgresRefreshSaysWhoItIs(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	tenants := twoTenants(a)
	for _, tenant := range tenants {
		rec := a.refresh(tenant.refresh)
		s := a.signedIn(rec)
		assert.Equal(t, a.must(http.StatusOK, a.get("/api/v1/me", s.access)), decode(t, rec)["me"])
		assert.Equal(t, tenant.id, decode(t, rec)["me"].(map[string]any)["organization"].(map[string]any)["id"])
	}

	budi := a.addMember(ownerEmail, "budi@renovasirapi.id", "admin")
	_, err := a.pool.Exec(t.Context(), "UPDATE memberships SET role = 'viewer' WHERE role = 'admin'")
	require.NoError(t, err)
	rec := a.refresh(budi.refresh)
	assert.Equal(t, "viewer", decode(t, rec)["me"].(map[string]any)["role"], "the role of this moment")

	again := a.refresh(budi.refresh)
	assert.Equal(t, http.StatusUnauthorized, again.Code)
	assert.NotContains(t, again.Body.String(), "budi", "a used token says nothing about its owner")
}

func TestPostgresRefreshReuseRevokesSession(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	stolen := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	otherDevice := a.signedIn(a.login("sari@renovasirapi.id", testPassword))
	current := a.signedIn(a.refresh(stolen.refresh))

	assert.Equal(t, http.StatusUnauthorized, a.refresh(stolen.refresh).Code)
	assert.Equal(t, http.StatusUnauthorized, a.refresh(current.refresh).Code, "the newest token dies with the session")
	assert.Equal(t, 1, a.count("SELECT count(*) FROM sessions WHERE revoke_reason = 'token_reuse'"))
	assert.Equal(t, http.StatusOK, a.refresh(otherDevice.refresh).Code, "other sessions are not affected")
}

// Whoever comes second sees a used token. That has to hold when both requests
// arrive together, and the winner's new token must not outlive the session.
func TestPostgresRefreshConcurrentReuse(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	const requests = 8
	responses := make([]*httptest.ResponseRecorder, requests)
	var wg sync.WaitGroup
	for i := range requests {
		wg.Go(func() { responses[i] = a.refresh(s.refresh) })
	}
	wg.Wait()

	var winners []signIn
	for _, rec := range responses {
		if rec.Code == http.StatusOK {
			winners = append(winners, a.signedIn(rec))
			continue
		}
		assert.Equal(t, http.StatusUnauthorized, rec.Code, rec.Body.String())
	}
	require.Len(t, winners, 1)
	assert.Equal(t, http.StatusUnauthorized, a.refresh(winners[0].refresh).Code)
	assert.Equal(t, 1, a.count("SELECT count(*) FROM sessions WHERE revoke_reason = 'token_reuse'"))
}

func TestPostgresRefreshNeedsCookieAndHeader(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	withoutHeader := func(r *http.Request) { r.AddCookie(s.refresh) }
	for _, path := range []string{"/api/v1/auth/refresh", "/api/v1/auth/logout"} {
		assert.Equal(t, http.StatusBadRequest, a.do(http.MethodPost, path, nil, withoutHeader).Code, path)
	}
	withoutCookie := func(r *http.Request) { r.Header.Set("X-Corong-Client", "web") }
	assert.Equal(t, http.StatusUnauthorized, a.do(http.MethodPost, "/api/v1/auth/refresh", nil, withoutCookie).Code)
	madeUp := &http.Cookie{Name: refreshCookie, Value: "made-up"} //nolint:gosec // sent by the client, flags do not apply
	assert.Equal(t, http.StatusUnauthorized, a.refresh(madeUp).Code)

	planted := *s.refresh //nolint:gosec // sent by the client, flags do not apply
	planted.Name = "corong_refresh"
	assert.Equal(t, http.StatusUnauthorized, a.refresh(&planted).Code, "a subdomain can plant any name without the prefix")

	assert.Equal(t, http.StatusOK, a.refresh(s.refresh).Code, "none of the above touched the session")
}

func TestPostgresLogout(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	for range 2 {
		rec := a.do(http.MethodPost, "/api/v1/auth/logout", nil, withRefresh(s.refresh))
		require.Equal(t, http.StatusNoContent, rec.Code, rec.Body.String())
		cookies := rec.Result().Cookies()
		require.Len(t, cookies, 1)
		assert.Equal(t, refreshCookie, cookies[0].Name)
		assert.Equal(t, "/", cookies[0].Path)
		assert.True(t, cookies[0].Secure, "without it the browser would keep the cookie")
		assert.Negative(t, cookies[0].MaxAge)
	}
	assert.Equal(t, http.StatusUnauthorized, a.refresh(s.refresh).Code)
	assert.Equal(t, 1, a.count("SELECT count(*) FROM sessions WHERE revoke_reason = 'logout'"))
}

// A thief who replays a token and hangs up must not be able to undo the
// revocation that way.
func TestPostgresRefreshReuseSurvivesDisconnect(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	stolen := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.signedIn(a.refresh(stolen.refresh))
	require.NotContains(t, a.logs.String(), "refresh token reused")

	a.do(http.MethodPost, "/api/v1/auth/refresh", nil, withRefresh(stolen.refresh), disconnected(t))

	assert.Equal(t, 1, a.count("SELECT count(*) FROM sessions WHERE revoke_reason = 'token_reuse'"))
	assert.Contains(t, a.logs.String(), "refresh token reused, session revoked")
	assert.NotContains(t, a.logs.String(), stolen.refresh.Value)
}

func TestPostgresLogoutSurvivesDisconnect(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	a.do(http.MethodPost, "/api/v1/auth/logout", nil, withRefresh(s.refresh), disconnected(t))

	assert.Equal(t, 1, a.count("SELECT count(*) FROM sessions WHERE revoke_reason = 'logout'"))
}

// disconnected makes the request look like the client has already gone away.
func disconnected(t *testing.T) requestOption {
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	return func(r *http.Request) { *r = *r.WithContext(gone) }
}

func TestPostgresSigningInReplacesSession(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	const loginPath, registerPath = "/api/v1/auth/login", "/api/v1/auth/register"
	credentials := func(password string) map[string]string {
		return map[string]string{"email": "sari@renovasirapi.id", "password": password}
	}
	first := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	otherDevice := a.signedIn(a.login("sari@renovasirapi.id", testPassword))

	failed := a.do(http.MethodPost, loginPath, credentials("bukan ini sandinya"), withRefresh(first.refresh))
	require.Equal(t, http.StatusUnauthorized, failed.Code)
	assert.Equal(t, http.StatusOK, a.get("/api/v1/me", first.access).Code, "a failed login changes nothing")

	second := a.signedIn(a.do(http.MethodPost, loginPath, credentials(testPassword), withRefresh(first.refresh)))
	assert.Equal(t, http.StatusUnauthorized, a.get("/api/v1/me", first.access).Code)
	assert.Equal(t, http.StatusUnauthorized, a.refresh(first.refresh).Code)
	assert.Equal(t, http.StatusOK, a.get("/api/v1/me", second.access).Code)

	taken := a.do(http.MethodPost, registerPath, registration("sari@renovasirapi.id", "Lagi"), withRefresh(second.refresh))
	require.Equal(t, http.StatusConflict, taken.Code)
	assert.Equal(t, http.StatusOK, a.get("/api/v1/me", second.access).Code, "a failed registration changes nothing")

	third := a.signedIn(a.do(http.MethodPost, registerPath, registration("budi@biliar88.id", "Biliar 88"), withRefresh(second.refresh)))
	assert.Equal(t, http.StatusUnauthorized, a.get("/api/v1/me", second.access).Code)
	assert.Equal(t, http.StatusOK, a.get("/api/v1/me", third.access).Code)

	assert.Equal(t, http.StatusOK, a.get("/api/v1/me", otherDevice.access).Code, "other devices stay signed in")
}
