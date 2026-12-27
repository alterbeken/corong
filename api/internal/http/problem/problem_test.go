package problem

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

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
		{domain.ErrRegistrationClosed, http.StatusForbidden, true},
		{domain.ErrNoMail, http.StatusConflict, true},
		{&domain.FileImportedError{LeadsLeft: 3}, http.StatusConflict, true},
		{domain.ErrTooManyImports, http.StatusServiceUnavailable, true},
		{domain.ErrTooManySignIns, http.StatusServiceUnavailable, true},
		{&domain.RateLimitError{Wait: time.Second}, http.StatusTooManyRequests, true},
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

func TestWriteSaysHowLongToWait(t *testing.T) {
	for wait, want := range map[time.Duration]string{
		time.Millisecond: "1", time.Second: "1", 1001 * time.Millisecond: "2", time.Minute: "60",
	} {
		rec := httptest.NewRecorder()
		p, _ := FromError(&domain.RateLimitError{Wait: wait})
		Write(rec, p)
		assert.Equal(t, http.StatusTooManyRequests, rec.Code)
		assert.Equal(t, want, rec.Header().Get("Retry-After"), wait.String())
	}
	rec := httptest.NewRecorder()
	p, _ := FromError(domain.ErrTooManySignIns)
	Write(rec, p)
	assert.Equal(t, "5", rec.Header().Get("Retry-After"))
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
