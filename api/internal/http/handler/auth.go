package handler

import (
	"context"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/repo/queries"
	"github.com/alterbeken/corong/api/internal/service"
)

// The prefix makes browsers refuse the cookie unless it comes from this very host,
// with Secure, without a Domain and for every path. Without it, a page on another
// subdomain could plant its own and sign a visitor in to an account of its choice.
const refreshCookie = "__Host-corong_refresh"

type Auth struct {
	auth *service.Auth
}

func (h Auth) Register(ctx context.Context, req oapi.RegisterRequestObject) (oapi.RegisterResponseObject, error) {
	s, err := h.auth.Register(ctx, service.Registration{
		Email:            req.Body.Email,
		Password:         req.Body.Password,
		DisplayName:      req.Body.DisplayName,
		OrganizationName: req.Body.OrganizationName,
		UserAgent:        middleware.UserAgentFrom(ctx),
		PreviousToken:    cookieValue(req.Params.RefreshToken),
	})
	if err != nil {
		return nil, err
	}
	return oapi.Register201JSONResponse{SignedInJSONResponse: signedIn(s)}, nil
}

func (h Auth) Login(ctx context.Context, req oapi.LoginRequestObject) (oapi.LoginResponseObject, error) {
	s, err := h.auth.Login(ctx, service.Credentials{
		Email:         req.Body.Email,
		Password:      req.Body.Password,
		UserAgent:     middleware.UserAgentFrom(ctx),
		PreviousToken: cookieValue(req.Params.RefreshToken),
	})
	if err != nil {
		return nil, err
	}
	return oapi.Login200JSONResponse{SignedInJSONResponse: signedIn(s)}, nil
}

func (h Auth) Refresh(ctx context.Context, req oapi.RefreshRequestObject) (oapi.RefreshResponseObject, error) {
	if req.Params.RefreshToken == nil {
		return nil, domain.ErrUnauthenticated
	}
	s, profile, err := h.auth.Refresh(ctx, *req.Params.RefreshToken)
	if err != nil {
		return nil, err
	}
	tokens := signedIn(s)
	return oapi.Refresh200JSONResponse{
		Body: oapi.RefreshedSession{
			AccessToken: tokens.Body.AccessToken, ExpiresIn: tokens.Body.ExpiresIn, Me: meBody(profile),
		},
		Headers: oapi.Refresh200ResponseHeaders{SetCookie: tokens.Headers.SetCookie},
	}, nil
}

func (h Auth) Logout(ctx context.Context, req oapi.LogoutRequestObject) (oapi.LogoutResponseObject, error) {
	if err := h.auth.Logout(ctx, cookieValue(req.Params.RefreshToken)); err != nil {
		return nil, err
	}
	// A negative MaxAge deletes the cookie.
	cleared := newRefreshCookie("", -time.Second)
	return oapi.Logout204Response{Headers: oapi.Logout204ResponseHeaders{SetCookie: &cleared}}, nil
}

func (h Auth) SwitchOrganization(ctx context.Context, req oapi.SwitchOrganizationRequestObject) (oapi.SwitchOrganizationResponseObject, error) {
	s, err := h.auth.Switch(ctx, middleware.ActorFrom(ctx), domain.OrgID(req.Body.OrganizationId), browser(ctx, req.Params.RefreshToken))
	if err != nil {
		return nil, err
	}
	return oapi.SwitchOrganization200JSONResponse{SignedInJSONResponse: signedIn(s)}, nil
}

func (h Auth) ListMyOrganizations(ctx context.Context, _ oapi.ListMyOrganizationsRequestObject) (oapi.ListMyOrganizationsResponseObject, error) {
	orgs, err := h.auth.Organizations(ctx, middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	items := make([]oapi.MyOrganization, len(orgs))
	for i, o := range orgs {
		items[i] = oapi.MyOrganization{Id: uuid.UUID(o.ID), Name: o.Name, Role: oapi.Role(o.Role)}
	}
	return oapi.ListMyOrganizations200JSONResponse{Items: items}, nil
}

func browser(ctx context.Context, cookie *string) service.Browser {
	return service.Browser{UserAgent: middleware.UserAgentFrom(ctx), PreviousToken: cookieValue(cookie)}
}

func (h Auth) GetMe(ctx context.Context, _ oapi.GetMeRequestObject) (oapi.GetMeResponseObject, error) {
	p, err := h.auth.Profile(ctx, middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	return oapi.GetMe200JSONResponse(meBody(p)), nil
}

func meBody(p queries.GetProfileRow) oapi.Me {
	return oapi.Me{
		User: oapi.User{Id: uuid.UUID(p.ID), Email: p.Email, DisplayName: p.DisplayName},
		Role: oapi.Role(p.Role),
		Organization: oapi.Organization{
			Id:       uuid.UUID(p.OrgID),
			Name:     p.OrgName,
			Slug:     p.OrgSlug,
			Plan:     oapi.OrganizationPlan(p.OrgPlan),
			Timezone: p.OrgTimezone,

			StoreContactPhones: p.OrgStoreContactPhones,
		},
	}
}

func cookieValue(v *string) string {
	if v == nil {
		return ""
	}
	return *v
}

func signedIn(s service.IssuedTokens) oapi.SignedInJSONResponse {
	cookie := newRefreshCookie(s.RefreshToken, s.SessionTTL)
	return oapi.SignedInJSONResponse{
		Body: oapi.AccessToken{
			AccessToken: s.AccessToken,
			ExpiresIn:   int(s.AccessTTL / time.Second),
		},
		Headers: oapi.SignedInResponseHeaders{SetCookie: &cookie},
	}
}

// Secure is always on. Browsers that treat http://localhost as secure accept the
// cookie there, so local development does not need an exception.
func newRefreshCookie(token string, ttl time.Duration) string {
	c := http.Cookie{
		Name:     refreshCookie,
		Value:    token,
		Path:     "/",
		MaxAge:   int(ttl / time.Second),
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
	}
	return c.String()
}
