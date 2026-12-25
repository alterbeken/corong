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

type Invites struct {
	invites *service.Invites
}

func (h Invites) ListInvites(ctx context.Context, _ oapi.ListInvitesRequestObject) (oapi.ListInvitesResponseObject, error) {
	invites, err := h.invites.List(ctx, middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	items := make([]oapi.Invite, len(invites))
	for i, invite := range invites {
		items[i] = inviteBody(invite)
	}
	return oapi.ListInvites200JSONResponse{Items: items}, nil
}

func (h Invites) CreateInvite(ctx context.Context, req oapi.CreateInviteRequestObject) (oapi.CreateInviteResponseObject, error) {
	invite, err := h.invites.Create(ctx, middleware.ActorFrom(ctx), req.Body.Email, domain.Role(req.Body.Role))
	if err != nil {
		return nil, err
	}
	return oapi.CreateInvite201JSONResponse(inviteBody(invite)), nil
}

func (h Invites) RevokeInvite(ctx context.Context, req oapi.RevokeInviteRequestObject) (oapi.RevokeInviteResponseObject, error) {
	if err := h.invites.Revoke(ctx, middleware.ActorFrom(ctx), domain.InviteID(req.InviteId)); err != nil {
		return nil, err
	}
	return oapi.RevokeInvite204Response{}, nil
}

func (h Invites) AcceptInvite(ctx context.Context, req oapi.AcceptInviteRequestObject) (oapi.AcceptInviteResponseObject, error) {
	s, err := h.invites.Accept(ctx, service.Acceptance{
		Token:       req.Token,
		Actor:       middleware.ActorFrom(ctx),
		DisplayName: req.Body.DisplayName,
		Password:    valueOr(req.Body.Password, ""),
		Browser:     browser(ctx, req.Params.RefreshToken),
	})
	if err != nil {
		return nil, err
	}
	return oapi.AcceptInvite200JSONResponse{SignedInJSONResponse: signedIn(s)}, nil
}

func inviteBody(row queries.ListOpenInvitesRow) oapi.Invite {
	i := row.Invite
	return oapi.Invite{
		Id: uuid.UUID(i.ID), Email: i.Email, Role: oapi.Role(i.Role), ExpiresAt: i.ExpiresAt,
		InvitedBy: oapi.NamedRef{Id: uuid.UUID(i.InvitedBy), Name: row.SenderName},
	}
}
