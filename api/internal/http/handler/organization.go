package handler

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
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
		items[i] = memberBody(queries.GetMemberRow(m))
	}
	return oapi.ListMembers200JSONResponse{Items: items}, nil
}

func (h Organization) UpdateMember(ctx context.Context, req oapi.UpdateMemberRequestObject) (oapi.UpdateMemberResponseObject, error) {
	member, err := h.orgs.SetRole(ctx, middleware.ActorFrom(ctx), domain.UserID(req.MemberId), domain.Role(req.Body.Role))
	if err != nil {
		return nil, err
	}
	return oapi.UpdateMember200JSONResponse(memberBody(member)), nil
}

func (h Organization) RemoveMember(ctx context.Context, req oapi.RemoveMemberRequestObject) (oapi.RemoveMemberResponseObject, error) {
	if err := h.orgs.Remove(ctx, middleware.ActorFrom(ctx), domain.UserID(req.MemberId)); err != nil {
		return nil, err
	}
	return oapi.RemoveMember204Response{}, nil
}

func (h Organization) ListAuditLog(ctx context.Context, req oapi.ListAuditLogRequestObject) (oapi.ListAuditLogResponseObject, error) {
	page, err := h.orgs.AuditLog(ctx, middleware.ActorFrom(ctx), valueOr(req.Params.Limit, 0), valueOr(req.Params.Cursor, ""))
	if err != nil {
		return nil, err
	}
	items := make([]oapi.AuditEntry, len(page.Entries))
	for i, e := range page.Entries {
		items[i] = oapi.AuditEntry{
			Id: e.ID, Actor: oapi.NamedRef{Id: uuid.UUID(e.ActorUserID), Name: e.ActorName},
			Action: e.Action, Entity: e.Entity, EntityId: e.EntityID, EntityName: nilIfEmpty(e.EntityName), CreatedAt: e.CreatedAt,
		}
		if err := json.Unmarshal(e.Meta, &items[i].Meta); err != nil {
			return nil, fmt.Errorf("read audit meta: %w", err)
		}
	}
	return oapi.ListAuditLog200JSONResponse{Items: items, NextCursor: nilIfEmpty(page.Next)}, nil
}

func nilIfEmpty(text string) *string {
	if text == "" {
		return nil
	}
	return &text
}

func memberBody(m queries.GetMemberRow) oapi.Member {
	return oapi.Member{
		User:     oapi.User{Id: uuid.UUID(m.ID), Email: m.Email, DisplayName: m.DisplayName},
		Role:     oapi.Role(m.Role),
		JoinedAt: m.JoinedAt,
	}
}

func organizationBody(o queries.Organization) oapi.Organization {
	return oapi.Organization{
		Id: uuid.UUID(o.ID), Name: o.Name, Slug: o.Slug, Plan: oapi.OrganizationPlan(o.Plan), Timezone: o.Timezone,
		StoreContactPhones: o.StoreContactPhones,
	}
}
