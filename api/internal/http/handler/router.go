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
	"github.com/alterbeken/corong/api/internal/ingest"
	"github.com/alterbeken/corong/api/internal/places"
	"github.com/alterbeken/corong/api/internal/service"
)

// Far more than the largest form of the web app.
const maxBodyBytes = 64 << 10

var otherBodies = map[string]middleware.BodyRule{
	// Up to 500 leads.
	"POST /api/v1/ingest/leads": {Type: "application/json", MaxBytes: 1 << 20},
	// The file and the multipart headers around it.
	"POST /api/v1/imports": {Type: "multipart/form-data", MaxBytes: ingest.MaxFileBytes + 64<<10},
}

type Deps struct {
	Logger    *slog.Logger
	DB        Pinger
	Auth      *service.Auth
	Orgs      *service.Organizations
	Invites   *service.Invites
	Reference *service.Reference
	Leads     *service.Leads
	Ingestion *service.Ingestion
	Imports   *service.Imports
	Analytics *service.Analytics
	Limits    *middleware.Limits
	// MaxIngests is how many requests with an API key may run at once, for all
	// organizations together.
	MaxIngests int
	// Origins of other web pages that may use the API.
	Origins []string
	// ProxySecret closes the API to everyone but the proxy that sends it.
	ProxySecret []byte
}

// server combines the handlers into the one interface oapi-codegen expects.
type server struct {
	Health
	Auth
	Organization
	Invites
	Reference
	Leads
	Ingestion
	Imports
	Analytics
}

// How many exported files may be in memory at once, for all organizations together.
const maxExports = 4

func NewRouter(d Deps) (http.Handler, error) {
	spec, err := oapi.GetSpec()
	if err != nil {
		return nil, fmt.Errorf("load openapi spec: %w", err)
	}
	guard := middleware.Guard{
		Sessions: d.Auth, Keys: d.Ingestion, Limits: d.Limits, Access: middleware.RouteAccess(spec), Logger: d.Logger,
		Ingests: places.New(d.MaxIngests), Exports: places.New(maxExports),
	}
	sameSite, err := middleware.SameSite(d.Origins)
	if err != nil {
		return nil, err
	}

	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.Logging(d.Logger), middleware.Recover(d.Logger),
		middleware.ResponseHeaders, middleware.Gateway(d.ProxySecret), middleware.CORS(d.Origins), sameSite, middleware.UserAgent, middleware.Body(maxBodyBytes, otherBodies))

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
		Invites:      Invites{invites: d.Invites},
		Reference:    Reference{reference: d.Reference},
		Leads:        Leads{leads: d.Leads},
		Ingestion:    Ingestion{ingestion: d.Ingestion},
		Imports:      Imports{imports: d.Imports},
		Analytics:    Analytics{analytics: d.Analytics},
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
		Middlewares: []oapi.MiddlewareFunc{guard.Middleware},
		ErrorHandlerFunc: func(w http.ResponseWriter, _ *http.Request, err error) {
			problem.Write(w, problem.New(http.StatusBadRequest, err.Error()))
		},
	}), nil
}
