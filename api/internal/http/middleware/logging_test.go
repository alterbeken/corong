package middleware

import (
	"bytes"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
)

func TestLoggingNeverWritesTheAddress(t *testing.T) {
	var logs bytes.Buffer
	r := chi.NewRouter()
	r.Use(Logging(slog.New(slog.NewTextHandler(&logs, nil))))
	r.Post("/invites/{token}/accept", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })

	for _, tt := range []struct {
		method, path, route string
		status              int
	}{
		{http.MethodPost, "/invites/rahasia/accept", "/invites/{token}/accept", http.StatusNoContent},
		{http.MethodPost, "/invites/rahasia/accept?q=rahasia", "/invites/{token}/accept", http.StatusNoContent},
		{http.MethodGet, "/invites/rahasia/accept", "none", http.StatusMethodNotAllowed},
		{http.MethodPost, "/invites/rahasia/accept/", "none", http.StatusNotFound},
		{http.MethodPost, "/invites/rahasia", "none", http.StatusNotFound},
	} {
		logs.Reset()
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), tt.method, tt.path, nil))
		assert.Equal(t, tt.status, rec.Code, tt.path)
		assert.Contains(t, logs.String(), "route="+tt.route, tt.path)
		assert.NotContains(t, logs.String(), "rahasia", tt.path)
	}
}
