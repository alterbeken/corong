package handler

import (
	"context"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"strings"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/ingest"
	"github.com/alterbeken/corong/api/internal/service"
)

type Imports struct {
	imports *service.Imports
}

func (h Imports) CreateImport(ctx context.Context, req oapi.CreateImportRequestObject) (oapi.CreateImportResponseObject, error) {
	actor := middleware.ActorFrom(ctx)
	filename, content, err := h.receive(actor, req.Body)
	if err != nil {
		return nil, err
	}
	dryRun := valueOr(req.Params.DryRun, false)
	report, err := h.imports.Run(ctx, actor, filename, content, dryRun)
	if err != nil {
		return nil, err
	}
	if dryRun {
		return oapi.CreateImport200JSONResponse(importBody(report)), nil
	}
	return oapi.CreateImport201JSONResponse(importBody(report)), nil
}

// receive reads the file if there is a place for one more.
func (h Imports) receive(actor domain.Actor, body *multipart.Reader) (name string, content []byte, err error) {
	done, err := h.imports.StartUpload(actor)
	if err != nil {
		// Browsers do not read an answer that comes while they are still sending. So
		// the rest is let through, without keeping any of it.
		for skipped := error(nil); skipped == nil; {
			_, skipped = body.NextPart()
		}
		return "", nil, err
	}
	defer done()
	return readFile(body)
}

// readFile returns the part called file. Parts before it are skipped.
func readFile(body *multipart.Reader) (name string, content []byte, err error) {
	for {
		part, err := body.NextPart()
		if err != nil {
			return "", nil, uploadError(err)
		}
		if part.FormName() != "file" {
			continue
		}
		content, err := io.ReadAll(io.LimitReader(part, ingest.MaxFileBytes+1))
		if err != nil {
			return "", nil, uploadError(err)
		}
		if len(content) > ingest.MaxFileBytes {
			return "", nil, domain.Invalid("file", "too_large", "must be at most 4 MB")
		}
		return part.FileName(), content, nil
	}
}

func uploadError(err error) error {
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return domain.Invalid("file", "too_large", "must be at most 4 MB")
	}
	// The connection was too slow for the time a request may take.
	if errors.Is(err, os.ErrDeadlineExceeded) {
		return domain.Invalid("file", "took_too_long", "took too long to arrive, split it into smaller files")
	}
	return domain.Invalid("file", "required", "is required")
}

func (h Imports) GetImport(ctx context.Context, req oapi.GetImportRequestObject) (oapi.GetImportResponseObject, error) {
	report, err := h.imports.Get(ctx, middleware.ActorFrom(ctx), domain.ImportID(req.ImportId))
	if err != nil {
		return nil, err
	}
	return oapi.GetImport200JSONResponse(importBody(report)), nil
}

func (h Imports) DeleteImportedLeads(ctx context.Context, req oapi.DeleteImportedLeadsRequestObject) (oapi.DeleteImportedLeadsResponseObject, error) {
	deleted, err := h.imports.DeleteLeads(ctx, middleware.ActorFrom(ctx), domain.ImportID(req.ImportId))
	if err != nil {
		return nil, err
	}
	return oapi.DeleteImportedLeads200JSONResponse{Deleted: deleted}, nil
}

func (h Imports) GetImportTemplate(ctx context.Context, _ oapi.GetImportTemplateRequestObject) (oapi.GetImportTemplateResponseObject, error) {
	template, err := h.imports.Template(middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	return oapi.GetImportTemplate200TextcsvResponse{
		Body: strings.NewReader(template), ContentLength: int64(len(template)),
	}, nil
}

func importBody(r service.ImportReport) oapi.ImportJob {
	body := oapi.ImportJob{
		Id: (*uuid.UUID)(r.ID), Status: oapi.Preview, Filename: r.Filename, TotalRows: r.Total, OkRows: r.OK,
		DuplicateRows: r.Duplicate, ErrorRows: r.Failed, ErrorsTruncated: r.Truncated(), CreatedAt: r.CreatedAt,
		Errors: make([]oapi.ImportError, len(r.Errors)),
	}
	if r.ID != nil {
		body.Status = oapi.Completed
	}
	if r.Left != nil {
		body.LeadsLeft, body.LeadsWorkedOn = &r.Left.Leads, &r.Left.WorkedOn
	}
	if n := r.Notices; n != nil {
		body.Notices = &oapi.ImportNotices{
			RowsWithoutExternalId: n.WithoutExternalID, RowsWithoutClockTime: n.WithoutClock, IgnoredColumns: n.IgnoredColumns,
			UnknownSources: oapi.UnknownNames(n.UnknownSources), UnknownPartners: oapi.UnknownNames(n.UnknownPartners),
		}
	}
	for i, e := range r.Errors {
		body.Errors[i] = oapi.ImportError{Row: e.Row, Field: e.Field, Code: e.Code, Message: e.Message}
	}
	return body
}
