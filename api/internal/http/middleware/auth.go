package middleware

import (
	"context"
	"log/slog"
	"net/http"
	"strings"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/go-chi/chi/v5"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/problem"
)

type Authenticator interface {
	Authenticate(ctx context.Context, accessToken string) (domain.Actor, error)
}

type actorKey struct{}

// PublicRoutes lists the operations in openapi.yaml that say security: [], as
// "METHOD /path".
func PublicRoutes(spec *openapi3.T) map[string]bool {
	public := map[string]bool{}
	for path, item := range spec.Paths.Map() {
		for method, op := range item.Operations() {
			if op.Security != nil && len(*op.Security) == 0 {
				public[method+" "+path] = true
			}
		}
	}
	return public
}

// Authenticate requires a valid access token on every route that is not in
// public, so forgetting to classify a new endpoint leaves it closed.
func Authenticate(auth Authenticator, public map[string]bool, logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if public[r.Method+" "+chi.RouteContext(r.Context()).RoutePattern()] {
				next.ServeHTTP(w, r)
				return
			}
			scheme, token, _ := strings.Cut(r.Header.Get("Authorization"), " ")
			if !strings.EqualFold(scheme, "Bearer") || token == "" {
				WriteError(logger, w, r, domain.ErrUnauthenticated)
				return
			}
			actor, err := auth.Authenticate(r.Context(), token)
			if err != nil {
				WriteError(logger, w, r, err)
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), actorKey{}, actor)))
		})
	}
}

// ActorFrom returns the zero Actor when nobody is signed in. Its role is empty,
// so every permission check refuses it.
func ActorFrom(ctx context.Context) domain.Actor {
	actor, _ := ctx.Value(actorKey{}).(domain.Actor)
	return actor
}

// WriteError answers with the problem for err, and logs the errors that have
// none.
func WriteError(logger *slog.Logger, w http.ResponseWriter, r *http.Request, err error) {
	p, known := problem.FromError(err)
	if !known {
		logger.ErrorContext(r.Context(), "request failed",
			slog.String("request_id", RequestIDFrom(r.Context())),
			slog.Any("error", err),
		)
	}
	problem.Write(w, p)
}
