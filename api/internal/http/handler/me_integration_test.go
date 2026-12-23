//go:build integration

package handler

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPostgresMe(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	rec := a.get("/api/v1/me", s.access)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	me := decode(t, rec)
	assert.Equal(t, "owner", me["role"])
	assert.Equal(t, "sari@renovasirapi.id", me["user"].(map[string]any)["email"])
	org := me["organization"].(map[string]any)
	assert.Equal(t, "renovasi-rapi", org["slug"])
	assert.Equal(t, "free", org["plan"])
	assert.Equal(t, "Asia/Jakarta", org["timezone"])
	assert.NotContains(t, rec.Body.String(), "argon2")

	for name, header := range map[string]string{
		"no header":        "",
		"other scheme":     "Basic " + s.access,
		"empty token":      "Bearer ",
		"refresh as token": "Bearer " + s.refresh.Value,
	} {
		t.Run(name, func(t *testing.T) {
			rec := a.do(http.MethodGet, "/api/v1/me", nil, func(r *http.Request) { r.Header.Set("Authorization", header) })
			assert.Equal(t, http.StatusUnauthorized, rec.Code)
			assert.Equal(t, "Bearer", rec.Header().Get("WWW-Authenticate"))
		})
	}
}

// None of these waits for the access token to run out.
func TestPostgresAccessFollowsDatabase(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)

	t.Run("role change", func(t *testing.T) {
		s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
		_, err := a.pool.Exec(t.Context(), "UPDATE memberships SET role = 'viewer'")
		require.NoError(t, err)
		assert.Equal(t, "viewer", decode(t, a.get("/api/v1/me", s.access))["role"])
	})
	t.Run("logout", func(t *testing.T) {
		s := a.register("budi@biliar88.id", "Biliar 88")
		a.do(http.MethodPost, "/api/v1/auth/logout", nil, withRefresh(s.refresh))
		assert.Equal(t, http.StatusUnauthorized, a.get("/api/v1/me", s.access).Code)
	})
	t.Run("reused refresh token", func(t *testing.T) {
		s := a.register("dewi@kliniksehat.id", "Klinik Sehat")
		current := a.signedIn(a.refresh(s.refresh))
		a.refresh(s.refresh)
		assert.Equal(t, http.StatusUnauthorized, a.get("/api/v1/me", current.access).Code)
	})
	t.Run("removed member", func(t *testing.T) {
		s := a.register("agus@bengkeljaya.id", "Bengkel Jaya")
		_, err := a.pool.Exec(t.Context(), "DELETE FROM memberships")
		require.NoError(t, err)
		assert.Equal(t, http.StatusUnauthorized, a.get("/api/v1/me", s.access).Code)
	})
}

func TestPostgresAccessTokenExpires(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	a.now = a.now.Add(14 * time.Minute)
	assert.Equal(t, http.StatusOK, a.get("/api/v1/me", s.access).Code)
	a.now = a.now.Add(2 * time.Minute)
	assert.Equal(t, http.StatusUnauthorized, a.get("/api/v1/me", s.access).Code)
}
