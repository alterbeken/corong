package problem

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
)

func TestFromError(t *testing.T) {
	tests := []struct {
		err    error
		status int
		known  bool
	}{
		{domain.ErrInvalidCredentials, http.StatusUnauthorized, true},
		{domain.ErrUnauthenticated, http.StatusUnauthorized, true},
		{domain.ErrForbidden, http.StatusForbidden, true},
		{domain.ErrNoOrganization, http.StatusForbidden, true},
		{domain.ErrEmailTaken, http.StatusConflict, true},
		{fmt.Errorf("register: %w", domain.ErrEmailTaken), http.StatusConflict, true},
		{domain.ErrTooManyImports, http.StatusServiceUnavailable, true},
		{domain.Invalid("name", "required", "is required"), http.StatusUnprocessableEntity, true},
		{errors.New("dial tcp 10.0.0.5:5432: refused"), http.StatusInternalServerError, false},
	}
	for _, tt := range tests {
		t.Run(tt.err.Error(), func(t *testing.T) {
			p, known := FromError(tt.err)
			assert.Equal(t, tt.status, p.Status)
			assert.Equal(t, tt.known, known)
			assert.NotContains(t, p.Detail, "10.0.0.5")
		})
	}
}

func TestWriteIncludesFieldsAndRequestID(t *testing.T) {
	rec := httptest.NewRecorder()
	rec.Header().Set("X-Request-Id", "abc123")
	p, _ := FromError(domain.Invalid("password", "too_short", "must be at least 10 characters"))
	Write(rec, p)

	var body map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	assert.Equal(t, "application/problem+json", rec.Header().Get("Content-Type"))
	assert.Equal(t, "abc123", body["request_id"])
	assert.Empty(t, rec.Header().Get("Retry-After"))
	assert.Equal(t, []any{map[string]any{
		"field": "password", "code": "too_short", "message": "must be at least 10 characters",
	}}, body["errors"])
}
