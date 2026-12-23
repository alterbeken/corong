// Package problem writes RFC 9457 error responses. Every error that reaches
// a client goes through here, so the format is the same everywhere.
package problem

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/alterbeken/corong/api/internal/domain"
)

type Problem struct {
	Type      string       `json:"type"`
	Title     string       `json:"title"`
	Status    int          `json:"status"`
	Detail    string       `json:"detail,omitempty"`
	Instance  string       `json:"instance,omitempty"`
	RequestID string       `json:"request_id,omitempty"`
	Errors    []FieldError `json:"errors,omitempty"`
}

type FieldError struct {
	Field   string `json:"field"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

// New returns a problem with the standard title for status. Type stays
// about:blank until an error needs its own documented type.
func New(status int, detail string) Problem {
	return Problem{
		Type:   "about:blank",
		Title:  http.StatusText(status),
		Status: status,
		Detail: detail,
	}
}

// FromError is the one place where domain errors become HTTP statuses. ok is
// false for an error it does not know, which the caller logs and answers as 500.
func FromError(err error) (p Problem, ok bool) {
	var invalid *domain.ValidationError
	if errors.As(err, &invalid) {
		p = New(http.StatusUnprocessableEntity, "Some fields are not valid.")
		for _, f := range invalid.Fields {
			p.Errors = append(p.Errors, FieldError(f))
		}
		return p, true
	}

	switch {
	case errors.Is(err, domain.ErrInvalidCredentials):
		return New(http.StatusUnauthorized, "Email or password is wrong."), true
	case errors.Is(err, domain.ErrUnauthenticated):
		return New(http.StatusUnauthorized, "Sign in to continue."), true
	case errors.Is(err, domain.ErrForbidden):
		return New(http.StatusForbidden, "Your role does not allow this."), true
	case errors.Is(err, domain.ErrNoOrganization):
		return New(http.StatusForbidden, "This account does not belong to an organization."), true
	case errors.Is(err, domain.ErrEmailTaken):
		return New(http.StatusConflict, "This email is already registered."), true
	}
	return New(http.StatusInternalServerError, ""), false
}

// Write fills in the request ID from the response header, where the RequestID
// middleware has already put it.
func Write(w http.ResponseWriter, p Problem) {
	p.RequestID = w.Header().Get("X-Request-Id")
	if p.Status == http.StatusUnauthorized {
		w.Header().Set("WWW-Authenticate", "Bearer")
	}
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(p.Status)
	_ = json.NewEncoder(w).Encode(p)
}
