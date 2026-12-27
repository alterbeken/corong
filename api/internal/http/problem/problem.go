// Package problem writes RFC 9457 error responses. Every error that reaches
// a client goes through here, so the format is the same everywhere.
package problem

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"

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
	// ImportedFile is only there if a file was refused because of an earlier import.
	ImportedFile *ImportedFile `json:"imported_file,omitempty"`
	// RetryAfter is sent as a header, in seconds.
	RetryAfter int `json:"-"`
}

type FieldError struct {
	Field   string `json:"field"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

type ImportedFile struct {
	ImportID  uuid.UUID `json:"import_id"`
	LeadsLeft int       `json:"leads_left"`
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

	var tooLarge *http.MaxBytesError
	var limited *domain.RateLimitError
	var imported *domain.FileImportedError
	switch {
	case errors.As(err, &limited):
		p = New(http.StatusTooManyRequests, "Too many requests. Wait as long as Retry-After says.")
		// Rounded up, or the next try would come a moment too early.
		p.RetryAfter = int((limited.Wait + time.Second - 1) / time.Second)
		return p, true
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
	case errors.Is(err, domain.ErrRegistrationClosed):
		return New(http.StatusForbidden, "Registration is closed on this server."), true
	case errors.Is(err, domain.ErrNotFound):
		return New(http.StatusNotFound, "This does not exist, or not in your organization."), true
	case errors.Is(err, domain.ErrStageNotAllowed):
		return New(http.StatusConflict, "The lead cannot move from its current stage to this one."), true
	case errors.Is(err, domain.ErrLeadClosed):
		return New(http.StatusConflict, "A lead that was won or lost has no follow-up day."), true
	case errors.Is(err, domain.ErrNotLastMove):
		return New(http.StatusConflict, "Only the last move of a lead can be undone, and not its arrival."), true
	case errors.Is(err, domain.ErrSessionChanged):
		return New(http.StatusConflict, "You are signed in with another session now. Load the page again."), true
	case errors.Is(err, domain.ErrBadSignature):
		return New(http.StatusUnauthorized, "The signature is missing, wrong or more than 5 minutes off."), true
	case errors.Is(err, domain.ErrIdempotencyKeyReused):
		return New(http.StatusConflict, "This Idempotency-Key was used for a request with a different body."), true
	case errors.Is(err, domain.ErrTooManyAPIKeys):
		return New(http.StatusConflict, "There are 20 active API keys already. Revoke one that is not used."), true
	case errors.Is(err, domain.ErrLastOwner):
		return New(http.StatusConflict, "This is the last owner. Make someone else an owner first."), true
	case errors.Is(err, domain.ErrInviteInvalid):
		return New(http.StatusNotFound, "This invite is not valid. It may be expired, used or revoked."), true
	case errors.Is(err, domain.ErrInviteOtherEmail):
		return New(http.StatusForbidden, "This invite is for another email than the one of this account."), true
	case errors.Is(err, domain.ErrMailNotSent):
		return New(http.StatusServiceUnavailable, "The invite could not be sent by email, so there is none."), true
	case errors.Is(err, domain.ErrNoMail):
		return New(http.StatusConflict, "This server is not set up to send email, so it cannot invite anyone."), true
	case errors.As(err, &imported):
		p = New(http.StatusConflict, "This file was imported before, and leads from that import are still there. Delete them to import it again.")
		p.ImportedFile = &ImportedFile{ImportID: uuid.UUID(imported.ImportID), LeadsLeft: imported.LeadsLeft}
		return p, true
	case errors.Is(err, domain.ErrTooManyImports):
		p = New(http.StatusServiceUnavailable, "Too many imports are running. Try again in a moment.")
		p.RetryAfter = 10
		return p, true
	case errors.Is(err, domain.ErrTooManySignIns):
		p = New(http.StatusServiceUnavailable, "Too many people are signing in. Try again in a moment.")
		p.RetryAfter = 5
		return p, true
	case errors.Is(err, domain.ErrTooManyIngests), errors.Is(err, domain.ErrTooManyExports):
		p = New(http.StatusServiceUnavailable, "Too many requests are running. Try again in a moment.")
		p.RetryAfter = 5
		return p, true
	case errors.Is(err, domain.ErrIncompleteBody):
		return New(http.StatusBadRequest, "The request body broke off, or took too long to arrive."), true
	case errors.As(err, &tooLarge):
		return New(http.StatusRequestEntityTooLarge, "The request body is too large."), true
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
	if p.RetryAfter > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(p.RetryAfter))
	}
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(p.Status)
	_ = json.NewEncoder(w).Encode(p)
}
