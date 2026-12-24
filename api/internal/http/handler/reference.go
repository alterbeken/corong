package handler

import (
	"context"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/repo/queries"
	"github.com/alterbeken/corong/api/internal/service"
)

type Reference struct {
	reference *service.Reference
}

func (h Reference) ListSources(ctx context.Context, _ oapi.ListSourcesRequestObject) (oapi.ListSourcesResponseObject, error) {
	sources, err := h.reference.Sources(ctx, middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	items := make([]oapi.Source, len(sources))
	for i, s := range sources {
		items[i] = sourceBody(s)
	}
	return oapi.ListSources200JSONResponse{Items: items}, nil
}

func (h Reference) CreateSource(ctx context.Context, req oapi.CreateSourceRequestObject) (oapi.CreateSourceResponseObject, error) {
	source, err := h.reference.CreateSource(ctx, middleware.ActorFrom(ctx), req.Body.Name, string(req.Body.Kind))
	if err != nil {
		return nil, err
	}
	return oapi.CreateSource201JSONResponse(sourceBody(source)), nil
}

func (h Reference) UpdateSource(ctx context.Context, req oapi.UpdateSourceRequestObject) (oapi.UpdateSourceResponseObject, error) {
	source, err := h.reference.UpdateSource(ctx, middleware.ActorFrom(ctx), domain.SourceID(req.SourceId), req.Body.Name, (*string)(req.Body.Kind))
	if err != nil {
		return nil, err
	}
	return oapi.UpdateSource200JSONResponse(sourceBody(source)), nil
}

func (h Reference) ListPartners(ctx context.Context, _ oapi.ListPartnersRequestObject) (oapi.ListPartnersResponseObject, error) {
	partners, err := h.reference.Partners(ctx, middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	items := make([]oapi.Partner, len(partners))
	for i, p := range partners {
		items[i] = partnerBody(p)
	}
	return oapi.ListPartners200JSONResponse{Items: items}, nil
}

func (h Reference) CreatePartner(ctx context.Context, req oapi.CreatePartnerRequestObject) (oapi.CreatePartnerResponseObject, error) {
	partner, err := h.reference.CreatePartner(ctx, middleware.ActorFrom(ctx), req.Body.Name)
	if err != nil {
		return nil, err
	}
	return oapi.CreatePartner201JSONResponse(partnerBody(partner)), nil
}

func (h Reference) UpdatePartner(ctx context.Context, req oapi.UpdatePartnerRequestObject) (oapi.UpdatePartnerResponseObject, error) {
	partner, err := h.reference.UpdatePartner(ctx, middleware.ActorFrom(ctx), domain.PartnerID(req.PartnerId), req.Body.Name, req.Body.Active)
	if err != nil {
		return nil, err
	}
	return oapi.UpdatePartner200JSONResponse(partnerBody(partner)), nil
}

func sourceBody(s queries.Source) oapi.Source {
	return oapi.Source{Id: uuid.UUID(s.ID), Name: s.Name, Kind: oapi.SourceKind(s.Kind)}
}

func partnerBody(p queries.Partner) oapi.Partner {
	return oapi.Partner{Id: uuid.UUID(p.ID), Name: p.Name, Active: p.Active}
}
