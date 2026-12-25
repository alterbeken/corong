//go:build integration

package handler

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPostgresRegister(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)

	rec := a.do(http.MethodPost, "/api/v1/auth/register", registration("sari@renovasirapi.id", "Renovasi Rapi"))
	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	assert.EqualValues(t, 900, decode(t, rec)["expires_in"])

	cookie := a.signedIn(rec).refresh
	assert.Equal(t, "__Host-corong_refresh", cookie.Name)
	assert.Equal(t, "/", cookie.Path)
	assert.Empty(t, cookie.Domain, "a browser refuses the prefix with a domain")
	assert.Equal(t, 30*24*60*60, cookie.MaxAge)
	assert.True(t, cookie.HttpOnly)
	assert.True(t, cookie.Secure)
	assert.Equal(t, http.SameSiteLaxMode, cookie.SameSite)
	assert.NotContains(t, rec.Body.String(), cookie.Value, "the refresh token must not be readable by scripts")

	assert.Equal(t, 1, a.count(`
		SELECT count(*) FROM memberships m
		JOIN users u ON u.id = m.user_id
		JOIN organizations o ON o.id = m.org_id
		WHERE u.email = 'sari@renovasirapi.id' AND o.slug = 'renovasi-rapi' AND m.role = 'owner'`))

	t.Run("a taken email leaves nothing behind", func(t *testing.T) {
		rec := a.do(http.MethodPost, "/api/v1/auth/register", registration("Sari@RenovasiRapi.id", "Usaha Kedua"))
		assert.Equal(t, http.StatusConflict, rec.Code)
		assert.Equal(t, 1, a.count("SELECT count(*) FROM organizations"))
		assert.Equal(t, 1, a.count("SELECT count(*) FROM users"))
	})

	t.Run("a taken slug gets a random ending", func(t *testing.T) {
		a.register("budi@rapi.id", "Renovasi  Rapi!")
		assert.Equal(t, 1, a.count(`SELECT count(*) FROM organizations WHERE slug ~ '^renovasi-rapi-[a-z2-7]{5}$'`))
	})
}

func TestPostgresRegisterRejectsBadInput(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)

	tests := []struct{ name, field, value, code string }{
		{"no email", "email", "", "required"},
		{"not an email", "email", "sari", "invalid_email"},
		{"short password", "password", "singkat", "too_short"},
		{"common password", "password", "indonesia123", "too_common"},
		{"blank name", "display_name", "   ", "required"},
		{"control character", "organization_name", "Rapi\x00", "invalid"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			body := registration("sari@renovasirapi.id", "Renovasi Rapi")
			body[tt.field] = tt.value
			rec := a.do(http.MethodPost, "/api/v1/auth/register", body)

			require.Equal(t, http.StatusUnprocessableEntity, rec.Code, rec.Body.String())
			problem := decode(t, rec)
			fields := problem["errors"].([]any)
			require.Len(t, fields, 1)
			assert.Equal(t, tt.field, fields[0].(map[string]any)["field"])
			assert.Equal(t, tt.code, fields[0].(map[string]any)["code"])
			assert.Equal(t, rec.Header().Get("X-Request-Id"), problem["request_id"])
		})
	}
	assert.Zero(t, a.count("SELECT count(*) FROM users"))
}

func TestPostgresTooManyPasswordsAtOnce(t *testing.T) {
	t.Parallel()
	// Without any place, everybody finds all of them taken.
	a := newTestAPI(t, func(s *testSettings) { s.maxHashes, s.hashWait = 0, 20*time.Millisecond })

	for name, rec := range map[string]*httptest.ResponseRecorder{
		"login":    a.login("sari@renovasirapi.id", testPassword),
		"register": a.do(http.MethodPost, "/api/v1/auth/register", registration("sari@renovasirapi.id", "Renovasi Rapi")),
	} {
		assert.Equal(t, http.StatusServiceUnavailable, rec.Code, name)
		assert.Equal(t, "5", rec.Header().Get("Retry-After"), name)
	}
	assert.Zero(t, a.count("SELECT count(*) FROM users"))
}

func TestPostgresLogin(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	a.register("sari@renovasirapi.id", "Renovasi Rapi")

	a.now = a.now.Add(time.Hour)
	rec := a.login("SARI@renovasirapi.id", testPassword)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	a.signedIn(rec)
	assert.Equal(t, 1, a.count("SELECT count(*) FROM users WHERE last_login_at = $1", a.now))

	t.Run("wrong password and unknown email look the same", func(t *testing.T) {
		wrong := a.login("sari@renovasirapi.id", "bukan ini sandinya")
		unknown := a.login("budi@renovasirapi.id", testPassword)
		assert.Equal(t, http.StatusUnauthorized, wrong.Code)
		assert.Equal(t, http.StatusUnauthorized, unknown.Code)
		assert.Equal(t, decode(t, wrong)["detail"], decode(t, unknown)["detail"])
	})

	t.Run("opens the oldest membership", func(t *testing.T) {
		// Inserted with an earlier date, so insertion order cannot pass the test.
		_, err := a.pool.Exec(t.Context(), `
			WITH o AS (INSERT INTO organizations (name, slug) VALUES ('Biliar 88', 'biliar-88') RETURNING id)
			INSERT INTO memberships (org_id, user_id, role, created_at)
			SELECT o.id, u.id, 'viewer', $1 FROM o, users u`, a.now.Add(-48*time.Hour))
		require.NoError(t, err)

		a.signedIn(a.login("sari@renovasirapi.id", testPassword))
		assert.Equal(t, 1, a.count(`
			SELECT count(*) FROM sessions s JOIN organizations o ON o.id = s.org_id WHERE o.slug = 'biliar-88'`))
	})

	t.Run("a user without an organization cannot sign in", func(t *testing.T) {
		_, err := a.pool.Exec(t.Context(), "DELETE FROM memberships")
		require.NoError(t, err)
		assert.Equal(t, http.StatusForbidden, a.login("sari@renovasirapi.id", testPassword).Code)
	})
}

func TestPostgresRegistrationClosed(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.registrationClosed = true })
	rec := a.do(http.MethodPost, "/api/v1/auth/register", registration("sari@renovasirapi.id", "Renovasi Rapi"))
	body := a.must(http.StatusForbidden, rec)
	assert.Equal(t, "Registration is closed on this server.", body["detail"])
	assert.Empty(t, rec.Result().Cookies())
	assert.Zero(t, a.count("SELECT count(*) FROM users"))
}
