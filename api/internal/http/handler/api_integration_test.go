//go:build integration

package handler

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/platform"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/service"
	"github.com/alterbeken/corong/api/internal/testdb"
)

const testPassword = "kopi tubruk pagi" //nolint:gosec // only used against throwaway databases

// testAPI is the whole server on a real database, with a clock tests can move.
type testAPI struct {
	t      *testing.T
	pool   *pgxpool.Pool
	router http.Handler
	now    time.Time
	logs   bytes.Buffer
}

func newTestAPI(t *testing.T) *testAPI {
	a := &testAPI{t: t, pool: testdb.New(t), now: time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)}
	clock := func() time.Time { return a.now }
	store := repo.NewStore(a.pool)
	timezones, err := store.Timezones(t.Context())
	require.NoError(t, err)
	logger := slog.New(slog.NewTextHandler(&a.logs, nil))
	router, err := NewRouter(Deps{
		Logger: logger,
		DB:     a.pool,
		Orgs:   service.NewOrganizations(store, timezones),
		Auth: service.NewAuth(service.AuthConfig{
			Store:  store,
			Tokens: auth.NewAccessTokens([]byte(strings.Repeat("k", 32)), clock),
			Logger: logger,
			Now:    clock,
			NewID:  platform.NewID,
		}),
	})
	require.NoError(t, err)
	a.router = router
	return a
}

type requestOption func(*http.Request)

func (a *testAPI) do(method, path string, body any, opts ...requestOption) *httptest.ResponseRecorder {
	a.t.Helper()
	var reader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		require.NoError(a.t, err)
		reader = strings.NewReader(string(b))
	}
	req := httptest.NewRequestWithContext(a.t.Context(), method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for _, opt := range opts {
		opt(req)
	}
	rec := httptest.NewRecorder()
	a.router.ServeHTTP(rec, req)
	return rec
}

type signIn struct {
	access  string
	refresh *http.Cookie
}

func (a *testAPI) signedIn(rec *httptest.ResponseRecorder) signIn {
	a.t.Helper()
	require.Less(a.t, rec.Code, 300, rec.Body.String())
	cookies := rec.Result().Cookies()
	require.Len(a.t, cookies, 1)
	return signIn{access: decode(a.t, rec)["access_token"].(string), refresh: cookies[0]}
}

func registration(email, organization string) map[string]string {
	return map[string]string{
		"email": email, "password": testPassword, "display_name": "Sari Wulandari", "organization_name": organization,
	}
}

func (a *testAPI) register(email, organization string) signIn {
	a.t.Helper()
	return a.signedIn(a.do(http.MethodPost, "/api/v1/auth/register", registration(email, organization)))
}

func (a *testAPI) login(email, password string) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodPost, "/api/v1/auth/login", map[string]string{"email": email, "password": password})
}

func (a *testAPI) count(sql string, args ...any) int {
	a.t.Helper()
	var n int
	require.NoError(a.t, a.pool.QueryRow(a.t.Context(), sql, args...).Scan(&n))
	return n
}

func withRefresh(c *http.Cookie) requestOption {
	return func(r *http.Request) {
		r.Header.Set("X-Corong-Client", "web")
		r.AddCookie(c)
	}
}

func (a *testAPI) refresh(c *http.Cookie) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodPost, "/api/v1/auth/refresh", nil, withRefresh(c))
}

func withAccess(token string) requestOption {
	return func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+token) }
}

func (a *testAPI) get(path, accessToken string) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodGet, path, nil, withAccess(accessToken))
}
