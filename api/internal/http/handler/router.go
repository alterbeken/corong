package handler

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/http/problem"
	"github.com/alterbeken/corong/api/internal/service"
)

const maxBodyBytes = 1 << 20

type Deps struct {
	Logger *slog.Logger
	DB     Pinger
	Auth   *service.Auth
	Orgs   *service.Organizations
}

// server combines the handlers into the one interface oapi-codegen expects.
type server struct {
	Health
	Auth
	Organization
}

func NewRouter(d Deps) (http.Handler, error) {
	spec, err := oapi.GetSpec()
	if err != nil {
		return nil, fmt.Errorf("load openapi spec: %w", err)
	}
	authenticate := middleware.Authenticate(d.Auth, middleware.PublicRoutes(spec), d.Logger)

	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.Logging(d.Logger), middleware.Recover(d.Logger),
		middleware.NoStore, middleware.UserAgent, middleware.JSONBody(maxBodyBytes))

	r.NotFound(func(w http.ResponseWriter, _ *http.Request) {
		problem.Write(w, problem.New(http.StatusNotFound, ""))
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, _ *http.Request) {
		problem.Write(w, problem.New(http.StatusMethodNotAllowed, ""))
	})

	server := server{
		Health:       Health{db: d.DB, logger: d.Logger},
		Auth:         Auth{auth: d.Auth},
		Organization: Organization{orgs: d.Orgs},
	}
	validation := []oapi.StrictMiddlewareFunc{validateRequests(newValidator())}
	strict := oapi.NewStrictHandlerWithOptions(server, validation, oapi.StrictHTTPServerOptions{
		RequestErrorHandlerFunc: func(w http.ResponseWriter, _ *http.Request, err error) {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				problem.Write(w, problem.New(http.StatusRequestEntityTooLarge, "The request body is too large."))
				return
			}
			// The decoder's own message names Go types, so it stays out.
			problem.Write(w, problem.New(http.StatusBadRequest, "The body is not valid JSON for this endpoint."))
		},
		ResponseErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			middleware.WriteError(d.Logger, w, r, err)
		},
	})
	return oapi.HandlerWithOptions(strict, oapi.ChiServerOptions{
		BaseRouter:  r,
		Middlewares: []oapi.MiddlewareFunc{authenticate},
		ErrorHandlerFunc: func(w http.ResponseWriter, _ *http.Request, err error) {
			problem.Write(w, problem.New(http.StatusBadRequest, err.Error()))
		},
	}), nil
}
