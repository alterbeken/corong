package middleware

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestBody(t *testing.T) {
	var readErr error
	h := Body(10, map[string]BodyRule{"POST /unggah": {"multipart/form-data", 20}})(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		_, readErr = io.ReadAll(r.Body)
	}))

	tests := []struct {
		name        string
		path        string
		contentType string
		body        string
		status      int
		tooLarge    bool
	}{
		{"json", "/", "application/json", `{"a":1}`, http.StatusOK, false},
		{"json with charset", "/", "application/json; charset=utf-8", `{"a":1}`, http.StatusOK, false},
		{"no body", "/", "", "", http.StatusOK, false},
		{"form from another site", "/", "text/plain", `{"a":1}`, http.StatusUnsupportedMediaType, false},
		{"no content type", "/", "", `{"a":1}`, http.StatusUnsupportedMediaType, false},
		{"over the limit", "/", "application/json", `{"a":"0123456789"}`, http.StatusOK, true},
		{"upload", "/unggah", "multipart/form-data; boundary=x", "012345678901234", http.StatusOK, false},
		{"upload over its limit", "/unggah", "multipart/form-data; boundary=x", "0123456789012345678901", http.StatusOK, true},
		{"json as an upload", "/unggah", "application/json", `{"a":1}`, http.StatusUnsupportedMediaType, false},
		{"upload elsewhere", "/", "multipart/form-data; boundary=x", "0123", http.StatusUnsupportedMediaType, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			readErr = nil
			req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, tt.path, strings.NewReader(tt.body))
			req.Header.Set("Content-Type", tt.contentType)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			var maxBytes *http.MaxBytesError
			assert.Equal(t, tt.status, rec.Code)
			assert.Equal(t, tt.tooLarge, errors.As(readErr, &maxBytes))
		})
	}
}
