package handler

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
)

type fakeDB struct{ err error }

func (f fakeDB) Ping(context.Context) error { return f.err }

func serve(t *testing.T, db Pinger, method, path string) *httptest.ResponseRecorder {
	t.Helper()
	router, err := NewRouter(Deps{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), DB: db})
	require.NoError(t, err)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), method, path, nil))
	return rec
}

func decode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var body map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	return body
}

func TestHealthzIgnoresDatabase(t *testing.T) {
	rec := serve(t, fakeDB{err: errors.New("down")}, http.MethodGet, "/healthz")

	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "ok", decode(t, rec)["status"])
	assert.Len(t, rec.Header().Get(middleware.RequestIDHeader), 24)
}

func TestReadyz(t *testing.T) {
	t.Run("database up", func(t *testing.T) {
		rec := serve(t, fakeDB{}, http.MethodGet, "/readyz")

		assert.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "ok", decode(t, rec)["status"])
	})

	t.Run("database down", func(t *testing.T) {
		rec := serve(t, fakeDB{err: errors.New("connection refused")}, http.MethodGet, "/readyz")

		assert.Equal(t, http.StatusServiceUnavailable, rec.Code)
		assert.Equal(t, "application/problem+json", rec.Header().Get("Content-Type"))
		body := decode(t, rec)
		assert.Equal(t, float64(503), body["status"])
		assert.NotContains(t, body["detail"], "connection refused", "driver errors must not leak to clients")
	})
}

func TestUnknownRoutesReturnProblems(t *testing.T) {
	tests := []struct {
		method string
		path   string
		status int
	}{
		{http.MethodGet, "/nope", http.StatusNotFound},
		{http.MethodPost, "/healthz", http.StatusMethodNotAllowed},
	}
	for _, tt := range tests {
		t.Run(tt.method+" "+tt.path, func(t *testing.T) {
			rec := serve(t, fakeDB{}, tt.method, tt.path)

			assert.Equal(t, tt.status, rec.Code)
			assert.Equal(t, "application/problem+json", rec.Header().Get("Content-Type"))
			assert.Equal(t, float64(tt.status), decode(t, rec)["status"])
		})
	}
}

func TestEveryAnswerHasTheSecurityHeaders(t *testing.T) {
	for _, path := range []string{"/healthz", "/nope", "/api/v1/me"} {
		header := serve(t, fakeDB{}, http.MethodGet, path).Header()
		assert.Equal(t, "nosniff", header.Get("X-Content-Type-Options"), path)
		assert.Equal(t, "no-referrer", header.Get("Referrer-Policy"), path)
		assert.Equal(t, "no-store", header.Get("Cache-Control"), path)
	}
}

func TestOtherOrigins(t *testing.T) {
	const allowed = "https://laporan.example"
	ask := func(origins []string, method, origin string) *httptest.ResponseRecorder {
		router, err := NewRouter(Deps{Logger: slog.New(slog.DiscardHandler), DB: fakeDB{}, Origins: origins})
		require.NoError(t, err)
		req := httptest.NewRequestWithContext(t.Context(), method, "/api/v1/me", nil)
		req.Header.Set("Origin", origin)
		if method == http.MethodOptions {
			req.Header.Set("Access-Control-Request-Method", http.MethodGet)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}
	cors := func(rec *httptest.ResponseRecorder) []string {
		var names []string
		for name := range rec.Header() {
			if strings.HasPrefix(name, "Access-Control-") {
				names = append(names, name)
			}
		}
		return names
	}

	preflight := ask([]string{allowed}, http.MethodOptions, allowed)
	assert.Equal(t, http.StatusNoContent, preflight.Code)
	assert.Equal(t, allowed, preflight.Header().Get("Access-Control-Allow-Origin"))
	assert.Contains(t, preflight.Header().Get("Access-Control-Allow-Headers"), "Authorization")
	assert.NotContains(t, preflight.Header().Get("Access-Control-Allow-Headers"), "X-Corong-Client")

	answer := ask([]string{allowed}, http.MethodGet, allowed)
	assert.Equal(t, http.StatusUnauthorized, answer.Code, "an origin is not a sign-in")
	assert.Equal(t, allowed, answer.Header().Get("Access-Control-Allow-Origin"))
	for _, rec := range []*httptest.ResponseRecorder{preflight, answer} {
		assert.Empty(t, rec.Header().Get("Access-Control-Allow-Credentials"), "never with cookies")
		assert.Equal(t, "Origin", rec.Header().Get("Vary"))
	}

	for _, origin := range []string{"https://jahat.example", "https://laporan.example.jahat.example", "http://laporan.example", "null", ""} {
		for _, method := range []string{http.MethodOptions, http.MethodGet} {
			assert.Empty(t, cors(ask([]string{allowed}, method, origin)), "%s from %q", method, origin)
		}
	}
	assert.Empty(t, cors(ask(nil, http.MethodOptions, allowed)), "none unless configured")
}

func TestOtherOriginsCanUseEveryOperationWithASession(t *testing.T) {
	spec, err := oapi.GetSpec()
	require.NoError(t, err)
	access := middleware.RouteAccess(spec)
	for path, item := range spec.Paths.Map() {
		for method := range item.Operations() {
			if access[method+" "+path] != middleware.BySession {
				continue
			}
			const allowed = "https://laporan.example"
			router, err := NewRouter(Deps{Logger: slog.New(slog.DiscardHandler), DB: fakeDB{}, Origins: []string{"https://lain.example", allowed}})
			require.NoError(t, err)
			req := httptest.NewRequestWithContext(t.Context(), http.MethodOptions, path, nil)
			req.Header.Set("Origin", allowed)
			req.Header.Set("Access-Control-Request-Method", method)
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			assert.Equal(t, http.StatusNoContent, rec.Code, "%s %s", method, path)
			assert.Equal(t, allowed, rec.Header().Get("Access-Control-Allow-Origin"), "only the one that asks")
			assert.Contains(t, strings.Split(rec.Header().Get("Access-Control-Allow-Methods"), ", "), method, path)
		}
	}
}

// Without these headers a page of another origin sees a failed connection
// instead of the 429.
func TestOtherOriginsCanReadTheRateLimit(t *testing.T) {
	const allowed = "https://laporan.example"
	limits := middleware.NewLimits(middleware.RateLimits{SignIn: 1, Refresh: 1, Ingest: 1, User: 1}, nil, time.Now, slog.New(slog.DiscardHandler))
	router, err := NewRouter(Deps{Logger: slog.New(slog.DiscardHandler), DB: fakeDB{}, Limits: limits, Origins: []string{allowed}})
	require.NoError(t, err)
	ask := func(method string) *httptest.ResponseRecorder {
		req := httptest.NewRequestWithContext(t.Context(), method, "/api/v1/auth/login", nil)
		req.Header.Set("Origin", allowed)
		if method == http.MethodOptions {
			req.Header.Set("Access-Control-Request-Method", http.MethodPost)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	for range 3 {
		assert.Equal(t, http.StatusNoContent, ask(http.MethodOptions).Code)
	}
	assert.Equal(t, http.StatusBadRequest, ask(http.MethodPost).Code, "asking for permission is not a sign-in")
	limited := ask(http.MethodPost)
	assert.Equal(t, http.StatusTooManyRequests, limited.Code)
	assert.Equal(t, "60", limited.Header().Get("Retry-After"))
	assert.Equal(t, allowed, limited.Header().Get("Access-Control-Allow-Origin"))
	assert.Contains(t, limited.Header().Get("Access-Control-Expose-Headers"), "Retry-After")
}

// The API can have a public address of its own next to the one of the web app.
func TestOnlyTheProxyGetsIn(t *testing.T) {
	secret := strings.Repeat("p", 32)
	limits := middleware.NewLimits(middleware.RateLimits{SignIn: 1, Refresh: 1, Ingest: 1, User: 1}, nil, time.Now, slog.New(slog.DiscardHandler))
	router, err := NewRouter(Deps{Logger: slog.New(slog.DiscardHandler), DB: fakeDB{}, Limits: limits, ProxySecret: []byte(secret)})
	require.NoError(t, err)
	login := func(headers ...string) int {
		req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/api/v1/auth/login", nil)
		for i := 0; i < len(headers); i += 2 {
			req.Header.Set(headers[i], headers[i+1])
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec.Code
	}

	for _, address := range []string{"198.51.100.1", "198.51.100.2"} {
		assert.Equal(t, http.StatusForbidden, login(middleware.ClientIPHeader, address, "X-Forwarded-For", address, "CF-Connecting-IP", address))
	}
	visitor := []string{middleware.ProxySecretHeader, secret, middleware.ClientIPHeader, "203.0.113.9"}
	assert.Equal(t, http.StatusBadRequest, login(visitor...), "gets as far as the missing body")
	assert.Equal(t, http.StatusTooManyRequests, login(append(visitor, "X-Forwarded-For", "198.51.100.3")...))
	visitor[3] = "203.0.113.10"
	assert.Equal(t, http.StatusBadRequest, login(visitor...), "the next visitor has a limit of their own")

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/healthz", nil))
	assert.Equal(t, http.StatusOK, rec.Code, "the host checks this without the secret")
}

func TestContractNamesTheRateLimitEverywhere(t *testing.T) {
	spec, err := oapi.GetSpec()
	require.NoError(t, err)
	for path, item := range spec.Paths.Map() {
		for method, op := range item.Operations() {
			limited := op.Responses.Value("429")
			if !strings.HasPrefix(path, "/api/v1/") {
				assert.Nil(t, limited, "%s %s", method, path)
				continue
			}
			if assert.NotNil(t, limited, "%s %s", method, path) {
				assert.Contains(t, limited.Value.Headers, "Retry-After", "%s %s", method, path)
			}
		}
	}
}
