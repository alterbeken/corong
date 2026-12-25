package middleware

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/ingest"
	"github.com/alterbeken/corong/api/internal/places"
)

type noSessions struct{}

func (noSessions) Authenticate(context.Context, string) (domain.Actor, error) {
	return domain.Actor{}, domain.ErrUnauthenticated
}

type oneKey struct{ actor domain.KeyActor }

func (k oneKey) AuthenticateKey(context.Context, string) (domain.KeyActor, error) {
	return k.actor, nil
}

func (oneKey) CheckRequest(context.Context, domain.KeyActor, ingest.SignedRequest) error { return nil }

func testGuard(ingests int, handler http.HandlerFunc) (http.Handler, *bytes.Buffer) {
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	rates := RateLimits{SignIn: 100, Refresh: 100, Ingest: 100, User: 100}
	guard := Guard{
		Sessions: noSessions{},
		Keys:     oneKey{domain.KeyActor{OrgID: domain.OrgID(uuid.New())}},
		Limits:   NewLimits(rates, nil, newTestClock().read, logger),
		Access:   map[string]Access{"POST /kunci": ByAPIKey},
		Logger:   logger,
		Ingests:  places.New(ingests),
	}
	r := chi.NewRouter()
	r.With(guard.Middleware).Post("/kunci", handler)
	r.With(guard.Middleware).Post("/unggah", handler)
	return r, &logs
}

func send(ctx context.Context, h http.Handler, path string, body io.Reader) *httptest.ResponseRecorder {
	req := httptest.NewRequestWithContext(ctx, http.MethodPost, path, body)
	req.Header.Set("Authorization", "Bearer x")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// A browser that is still sending would report a lost connection.
func TestGuardReadsTheBodyBeforeItRefuses(t *testing.T) {
	h, _ := testGuard(1, nil)
	body := strings.NewReader(strings.Repeat("x", 9<<20))
	assert.Equal(t, http.StatusUnauthorized, send(t.Context(), h, "/unggah", body).Code)
	assert.Zero(t, body.Len())
}

type oneSession struct{ token string }

func (s oneSession) Authenticate(_ context.Context, token string) (domain.Actor, error) {
	if token != s.token {
		return domain.Actor{}, domain.ErrUnauthenticated
	}
	return domain.Actor{UserID: domain.UserID(uuid.New()), Role: domain.RoleViewer}, nil
}

func TestGuardWithAnOptionalToken(t *testing.T) {
	logger := slog.New(slog.DiscardHandler)
	guard := Guard{
		Sessions: oneSession{"baik"},
		Limits:   NewLimits(RateLimits{SignIn: 4, Refresh: 1, Ingest: 1, User: 1, Invite: 1}, nil, newTestClock().read, logger),
		Access:   map[string]Access{"POST /undangan": Optional},
		Logger:   logger,
	}
	var role domain.Role
	r := chi.NewRouter()
	r.With(guard.Middleware).Post("/undangan", func(_ http.ResponseWriter, r *http.Request) { role = ActorFrom(r.Context()).Role })
	call := func(authorization string) int {
		role = "none"
		req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/undangan", nil)
		if authorization != "" {
			req.Header.Set("Authorization", authorization)
		}
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec.Code
	}

	assert.Equal(t, http.StatusOK, call(""))
	assert.Empty(t, role)
	assert.Equal(t, http.StatusOK, call("Bearer baik"))
	assert.Equal(t, domain.RoleViewer, role)
	assert.Equal(t, http.StatusUnauthorized, call("Bearer rusak"), "never on as a stranger")
	assert.Equal(t, http.StatusUnauthorized, call("Basic baik"))
	assert.Equal(t, http.StatusTooManyRequests, call("Bearer baik"), "counted by address, with a token too")
}

type breaksOff struct{ err error }

func (b breaksOff) Read([]byte) (int, error) { return 0, b.err }

func TestGuardIngestPlaces(t *testing.T) {
	var h http.Handler
	again := false
	h, logs := testGuard(1, func(w http.ResponseWriter, _ *http.Request) {
		if again {
			return
		}
		again = true
		// The first one is not done yet, so there is no place for a second.
		rec := send(t.Context(), h, "/kunci", breaksOff{errors.New("must not be read")})
		assert.Equal(t, http.StatusServiceUnavailable, rec.Code)
		assert.Equal(t, "5", rec.Header().Get("Retry-After"))
		w.WriteHeader(http.StatusNoContent)
	})
	assert.Equal(t, http.StatusNoContent, send(t.Context(), h, "/kunci", strings.NewReader("{}")).Code)

	// Neither does a body that breaks off keep the place, nor is it a fault of the API.
	assert.Equal(t, http.StatusBadRequest, send(t.Context(), h, "/kunci", breaksOff{io.ErrUnexpectedEOF}).Code)
	assert.Equal(t, http.StatusOK, send(t.Context(), h, "/kunci", strings.NewReader("{}")).Code)
	assert.NotContains(t, logs.String(), "level=ERROR")
}

type oneActor struct{ domain.Actor }

func (a oneActor) Authenticate(context.Context, string) (domain.Actor, error) { return a.Actor, nil }

// The place is kept until the file is written, not only until it is made.
func TestGuardExportPlaces(t *testing.T) {
	logger := slog.New(slog.DiscardHandler)
	guard := Guard{
		Sessions: oneActor{domain.Actor{OrgID: domain.OrgID(uuid.New()), UserID: domain.UserID(uuid.New())}},
		Limits:   NewLimits(RateLimits{User: 100, Export: 100}, nil, newTestClock().read, logger),
		Logger:   logger,
		Exports:  places.New(2),
	}
	var h http.Handler
	export := func() *httptest.ResponseRecorder {
		req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/v1/leads/export.csv", nil)
		req.Header.Set("Authorization", "Bearer x")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	first := true
	r := chi.NewRouter()
	r.With(guard.Middleware).Get("/api/v1/leads/export.csv", func(w http.ResponseWriter, _ *http.Request) {
		if first {
			first = false
			// One organization gets half of the two places.
			second := export()
			assert.Equal(t, http.StatusServiceUnavailable, second.Code)
			assert.Equal(t, "5", second.Header().Get("Retry-After"))
		}
		w.WriteHeader(http.StatusOK)
	})
	h = r
	assert.Equal(t, http.StatusOK, export().Code)
	assert.Equal(t, http.StatusOK, export().Code, "the place is free again")
}

func TestWriteErrorWhenTheClientIsGone(t *testing.T) {
	for name, tt := range map[string]struct {
		gone  bool
		level string
	}{"gone": {true, "level=INFO"}, "still there": {false, "level=ERROR"}} {
		var logs bytes.Buffer
		ctx, cancel := context.WithCancel(t.Context())
		if tt.gone {
			cancel()
		}
		req := httptest.NewRequestWithContext(ctx, http.MethodGet, "/", nil)
		WriteError(slog.New(slog.NewTextHandler(&logs, nil)), httptest.NewRecorder(), req, context.Canceled)
		assert.Contains(t, logs.String(), tt.level, name)
		cancel()
	}
}
