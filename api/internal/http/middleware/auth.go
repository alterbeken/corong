package middleware

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/go-chi/chi/v5"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/problem"
	"github.com/alterbeken/corong/api/internal/ingest"
	"github.com/alterbeken/corong/api/internal/places"
)

// SessionHeader names the session a page was loaded in, on requests that change
// something.
const SessionHeader = "X-Corong-Session"

type Authenticator interface {
	Authenticate(ctx context.Context, accessToken string) (domain.Actor, error)
}

type KeyAuthenticator interface {
	AuthenticateKey(ctx context.Context, key string) (domain.KeyActor, error)
	CheckRequest(ctx context.Context, actor domain.KeyActor, req ingest.SignedRequest) error
}

type (
	actorKey    struct{}
	keyActorKey struct{}
)

type keyRequest struct {
	actor domain.KeyActor
	body  []byte
}

// Access says who may call an operation.
type Access int

const (
	// BySession is the zero value, so a route nobody classified stays closed.
	BySession Access = iota
	Public
	ByAPIKey
	// Optional is for strangers and signed-in users alike.
	Optional
)

// RouteAccess reads the security of every operation in openapi.yaml, by
// "METHOD /path". An operation without its own setting needs a session.
func RouteAccess(spec *openapi3.T) map[string]Access {
	access := map[string]Access{}
	for path, item := range spec.Paths.Map() {
		for method, op := range item.Operations() {
			if op.Security == nil {
				continue
			}
			if len(*op.Security) == 0 {
				access[method+" "+path] = Public
			} else if len((*op.Security)[0]) == 0 {
				access[method+" "+path] = Optional
			} else if _, ok := (*op.Security)[0]["apiKey"]; ok {
				access[method+" "+path] = ByAPIKey
			}
		}
	}
	return access
}

// Guard decides who gets in and how often.
type Guard struct {
	Sessions Authenticator
	Keys     KeyAuthenticator
	Limits   *Limits
	Access   map[string]Access
	Logger   *slog.Logger
	// Ingests are the places for requests with an API key. Each can hold a
	// megabyte until it is answered.
	Ingests *places.Places
	// Exports are the places for files with leads. Each is in memory until the client
	// has read it.
	Exports *places.Places
}

// Middleware requires a valid access token on every route, except where Access
// says otherwise. An API key does not open the routes for sessions, nor an
// access token the ones for API keys. Requests are counted before the body is
// read, by address where nobody signs in and otherwise by user or API key.
func (g Guard) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		route := r.Method + " " + chi.RouteContext(r.Context()).RoutePattern()
		ctx, done, err := g.admit(route, r)
		defer done()
		if err != nil {
			// Browsers do not read an answer that comes while they are still sending, so
			// they get to finish. An ingest sender is not a browser.
			if g.Access[route] != ByAPIKey {
				_, _ = io.Copy(io.Discard, r.Body)
			}
			WriteError(g.Logger, w, r, err)
			return
		}
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// admit returns the context for the handler. done gives back what the request
// has taken and is never nil.
func (g Guard) admit(route string, r *http.Request) (ctx context.Context, done func(), err error) {
	done = func() {}
	access := g.Access[route]
	if access == Public || access == Optional {
		if err := g.Limits.takePublic(route, r); err != nil {
			return nil, done, err
		}
		// An access token that does not work is an error here too. Going on as a
		// stranger would do something else than the sender asked for.
		if access == Public || r.Header.Get("Authorization") == "" {
			return r.Context(), done, nil
		}
	}
	scheme, token, _ := strings.Cut(r.Header.Get("Authorization"), " ")
	if !strings.EqualFold(scheme, "Bearer") || token == "" {
		return nil, done, domain.ErrUnauthenticated
	}
	if access == ByAPIKey {
		return g.admitKey(r, token)
	}
	return g.admitSession(route, r, token)
}

func (g Guard) admitSession(route string, r *http.Request, token string) (ctx context.Context, done func(), err error) {
	done = func() {}
	actor, err := g.Sessions.Authenticate(r.Context(), token)
	if err != nil {
		return nil, done, err
	}
	if err := g.Limits.takeUser(route, actor.UserID, r); err != nil {
		return nil, done, err
	}
	// The web app checks this before it sends anything. Here it also stops a
	// change if that check has a fault.
	if page := r.Header.Get(SessionHeader); page != "" && page != actor.SessionID.String() {
		return nil, done, domain.ErrSessionChanged
	}
	if route == exportRoute {
		leave, ok := g.Exports.Take(actor.OrgID)
		if !ok {
			return nil, done, domain.ErrTooManyExports
		}
		done = leave
	}
	return context.WithValue(r.Context(), actorKey{}, actor), done, nil
}

// admitKey checks the key before it reads the body, so a stranger cannot make
// the API hold a megabyte. The signature comes last, because it covers the exact
// bytes of the body. The generated code has already refused a request with two
// signatures or two Idempotency-Keys.
func (g Guard) admitKey(r *http.Request, token string) (ctx context.Context, done func(), err error) {
	done = func() {}
	actor, err := g.Keys.AuthenticateKey(r.Context(), token)
	if err != nil {
		return nil, done, err
	}
	if err := g.Limits.ingest.take(actor.KeyID.String()); err != nil {
		return nil, done, err
	}
	leave, ok := g.Ingests.Take(actor.OrgID)
	if !ok {
		return nil, done, domain.ErrTooManyIngests
	}
	body, err := io.ReadAll(r.Body)
	var tooLarge *http.MaxBytesError
	if err != nil && !errors.As(err, &tooLarge) {
		return nil, leave, domain.ErrIncompleteBody
	}
	if err != nil {
		return nil, leave, err
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	req := ingest.SignedRequest{IdempotencyKey: r.Header.Get("Idempotency-Key"), Body: body}
	if signature := r.Header.Values("X-Corong-Signature"); len(signature) > 0 {
		req.Header = &signature[0]
	}
	if err := g.Keys.CheckRequest(r.Context(), actor, req); err != nil {
		return nil, leave, err
	}
	return context.WithValue(r.Context(), keyActorKey{}, keyRequest{actor: actor, body: body}), leave, nil
}

// KeyActorFrom returns the machine behind the request and the body it sent. The
// zero KeyActor may do nothing.
func KeyActorFrom(ctx context.Context) (domain.KeyActor, []byte) {
	request, _ := ctx.Value(keyActorKey{}).(keyRequest)
	return request.actor, request.body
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
	if !known && r.Context().Err() != nil {
		// The client is gone, which is not a fault of the API.
		logger.InfoContext(r.Context(), "request abandoned",
			slog.String("request_id", RequestIDFrom(r.Context())),
			slog.Any("error", err),
		)
	} else if !known {
		logger.ErrorContext(r.Context(), "request failed",
			slog.String("request_id", RequestIDFrom(r.Context())),
			slog.Any("error", err),
		)
	}
	problem.Write(w, p)
}
