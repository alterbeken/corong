// Package handler implements the generated OpenAPI server interface and
// builds the router.
package handler

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/alterbeken/corong/api/internal/http/oapi"
)

const readyTimeout = 2 * time.Second

type Pinger interface {
	Ping(ctx context.Context) error
}

type Health struct {
	db     Pinger
	logger *slog.Logger
}

func (h Health) GetHealthz(context.Context, oapi.GetHealthzRequestObject) (oapi.GetHealthzResponseObject, error) {
	return oapi.GetHealthz200JSONResponse{Status: oapi.Ok}, nil
}

func (h Health) GetReadyz(ctx context.Context, _ oapi.GetReadyzRequestObject) (oapi.GetReadyzResponseObject, error) {
	ctx, cancel := context.WithTimeout(ctx, readyTimeout)
	defer cancel()

	if err := h.db.Ping(ctx); err != nil {
		h.logger.WarnContext(ctx, "readiness check failed", slog.Any("error", err))
		detail := "database did not answer"
		return oapi.GetReadyz503ApplicationProblemPlusJSONResponse{
			Type:   "about:blank",
			Title:  http.StatusText(http.StatusServiceUnavailable),
			Status: http.StatusServiceUnavailable,
			Detail: &detail,
		}, nil
	}
	return oapi.GetReadyz200JSONResponse{Status: oapi.Ok}, nil
}
