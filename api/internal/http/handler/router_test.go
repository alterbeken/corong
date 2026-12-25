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
