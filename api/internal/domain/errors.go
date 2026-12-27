package domain

import (
	"errors"
	"strings"
	"time"
)

var (
	// ErrInvalidCredentials covers both an unknown email and a wrong password.
	// Callers must not tell the two apart.
	ErrInvalidCredentials = errors.New("invalid credentials")
	ErrUnauthenticated    = errors.New("not signed in")
	ErrForbidden          = errors.New("not allowed for this role")
	ErrNoOrganization     = errors.New("user has no organization")
	ErrEmailTaken         = errors.New("email already registered")
	ErrRegistrationClosed = errors.New("registration is closed")
	// ErrNotFound is also the answer for something in another organization.
	ErrNotFound = errors.New("not found")
	// ErrSessionChanged means the page was loaded in another session than the
	// one that sent the request.
	ErrSessionChanged = errors.New("the session has changed")
	ErrBadSignature   = errors.New("missing, wrong or expired signature")
	// ErrIdempotencyKeyReused means the key came with a different request before.
	ErrIdempotencyKeyReused = errors.New("idempotency key was used for another request")
	ErrTooManyImports       = errors.New("too many imports are running")
	ErrTooManySignIns       = errors.New("too many passwords are being checked")
	ErrTooManyIngests       = errors.New("too many ingest requests are running")
	ErrTooManyExports       = errors.New("too many exports are running")
	ErrIncompleteBody       = errors.New("the request body broke off")
	ErrTooManyAPIKeys       = errors.New("too many active api keys")
	ErrLastOwner            = errors.New("an organization needs an owner")
	// ErrInviteInvalid covers an unknown, expired, used and revoked invite.
	ErrInviteInvalid    = errors.New("invite is not valid")
	ErrInviteOtherEmail = errors.New("invite is for another email")
	// ErrMailNotSent means nothing is left of what the mail was about.
	ErrMailNotSent = errors.New("mail could not be sent")
	// ErrNoMail means that this deployment cannot send any.
	ErrNoMail = errors.New("there is no mail server")
)

// FieldError describes one rejected input. Code is stable, so the web app can
// translate it. Message is for people reading the API response.
type FieldError struct {
	Field   string
	Code    string
	Message string
}

// RateLimitError means that someone sent too many requests.
type RateLimitError struct {
	// Wait is how long until the next one is allowed.
	Wait time.Duration
}

func (e *RateLimitError) Error() string { return "too many requests, wait " + e.Wait.String() }

// FileImportedError means that leads from an earlier import of the same file are still
// there.
type FileImportedError struct {
	ImportID  ImportID
	LeadsLeft int
}

func (e *FileImportedError) Error() string { return "this file was imported before" }

type ValidationError struct {
	Fields []FieldError
}

func (e *ValidationError) Error() string {
	names := make([]string, len(e.Fields))
	for i, f := range e.Fields {
		names[i] = f.Field + ": " + f.Code
	}
	return "invalid input: " + strings.Join(names, ", ")
}

func Invalid(field, code, message string) error {
	return &ValidationError{Fields: []FieldError{{Field: field, Code: code, Message: message}}}
}
