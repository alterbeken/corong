package handler

import (
	"context"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/service"
)

const (
	refreshCookie     = "corong_refresh"
	refreshCookiePath = "/api/v1/auth"
)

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
		PreviousToken:    cookieValue(req.Params.CorongRefresh),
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
		PreviousToken: cookieValue(req.Params.CorongRefresh),
	})
	if err != nil {
		return nil, err
	}
	return oapi.Login200JSONResponse{SignedInJSONResponse: signedIn(s)}, nil
}

func (h Auth) Refresh(ctx context.Context, req oapi.RefreshRequestObject) (oapi.RefreshResponseObject, error) {
	if req.Params.CorongRefresh == nil {
		return nil, domain.ErrUnauthenticated
	}
	s, err := h.auth.Refresh(ctx, *req.Params.CorongRefresh)
	if err != nil {
		return nil, err
	}
	return oapi.Refresh200JSONResponse{SignedInJSONResponse: signedIn(s)}, nil
}

func (h Auth) Logout(ctx context.Context, req oapi.LogoutRequestObject) (oapi.LogoutResponseObject, error) {
	if err := h.auth.Logout(ctx, cookieValue(req.Params.CorongRefresh)); err != nil {
		return nil, err
	}
	// A negative MaxAge deletes the cookie.
	cleared := newRefreshCookie("", -time.Second)
	return oapi.Logout204Response{Headers: oapi.Logout204ResponseHeaders{SetCookie: &cleared}}, nil
}

func (h Auth) GetMe(ctx context.Context, _ oapi.GetMeRequestObject) (oapi.GetMeResponseObject, error) {
	p, err := h.auth.Profile(ctx, middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	return oapi.GetMe200JSONResponse{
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
	}, nil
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

// Secure is always on. Chrome and Firefox accept such cookies from
// http://localhost, so local development does not need an exception.
func newRefreshCookie(token string, ttl time.Duration) string {
	c := http.Cookie{
		Name:     refreshCookie,
		Value:    token,
		Path:     refreshCookiePath,
		MaxAge:   int(ttl / time.Second),
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
	}
	return c.String()
}
