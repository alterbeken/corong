package handler

import (
	"context"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/repo/queries"
	"github.com/alterbeken/corong/api/internal/service"
)

type Organization struct {
	orgs *service.Organizations
}

func (h Organization) GetOrganization(ctx context.Context, _ oapi.GetOrganizationRequestObject) (oapi.GetOrganizationResponseObject, error) {
	org, err := h.orgs.Get(ctx, middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	return oapi.GetOrganization200JSONResponse(organizationBody(org)), nil
}

func (h Organization) UpdateOrganization(ctx context.Context, req oapi.UpdateOrganizationRequestObject) (oapi.UpdateOrganizationResponseObject, error) {
	org, err := h.orgs.Update(ctx, middleware.ActorFrom(ctx), service.OrganizationChange{
		Name: req.Body.Name, Timezone: req.Body.Timezone, StoreContactPhones: req.Body.StoreContactPhones,
	})
	if err != nil {
		return nil, err
	}
	return oapi.UpdateOrganization200JSONResponse(organizationBody(org)), nil
}

func (h Organization) ListMembers(ctx context.Context, _ oapi.ListMembersRequestObject) (oapi.ListMembersResponseObject, error) {
	members, err := h.orgs.Members(ctx, middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	items := make([]oapi.Member, len(members))
	for i, m := range members {
		items[i] = oapi.Member{
			User:     oapi.User{Id: uuid.UUID(m.ID), Email: m.Email, DisplayName: m.DisplayName},
			Role:     oapi.Role(m.Role),
			JoinedAt: m.JoinedAt,
		}
	}
	return oapi.ListMembers200JSONResponse{Items: items}, nil
}

func organizationBody(o queries.Organization) oapi.Organization {
	return oapi.Organization{
		Id: uuid.UUID(o.ID), Name: o.Name, Slug: o.Slug, Plan: oapi.OrganizationPlan(o.Plan), Timezone: o.Timezone,
		StoreContactPhones: o.StoreContactPhones,
	}
}
