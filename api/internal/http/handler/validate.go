package handler

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"strings"

	"github.com/go-playground/validator/v10"
	"github.com/go-playground/validator/v10/non-standard/validators"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/oapi"
)

func newValidator() *validator.Validate {
	v := validator.New(validator.WithRequiredStructEnabled())
	// Fails only for an empty tag name or a nil function.
	_ = v.RegisterValidation("notblank", validators.NotBlank)
	v.RegisterTagNameFunc(func(f reflect.StructField) string {
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		return name
	})
	return v
}

// validateRequests checks every request against the validate tags, which come
// from x-oapi-codegen-extra-tags in openapi.yaml.
func validateRequests(v *validator.Validate) oapi.StrictMiddlewareFunc {
	return func(next oapi.StrictHandlerFunc, _ string) oapi.StrictHandlerFunc {
		return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
			if err := check(v, request); err != nil {
				return nil, err
			}
			return next(ctx, w, r, request)
		}
	}
}

func check(v *validator.Validate, request any) error {
	err := v.Struct(request)
	var failed validator.ValidationErrors
	if !errors.As(err, &failed) {
		return err
	}
	fields := make([]domain.FieldError, len(failed))
	for i, f := range failed {
		code, message := describe(f)
		fields[i] = domain.FieldError{Field: f.Field(), Code: code, Message: message}
	}
	return &domain.ValidationError{Fields: fields}
}

func describe(f validator.FieldError) (code, message string) {
	switch f.Tag() {
	case "required", "notblank":
		return "required", "is required"
	case "email":
		return "invalid_email", "must be an email address"
	case "min":
		return "too_short", fmt.Sprintf("must be at least %s characters", f.Param())
	case "max":
		return "too_long", fmt.Sprintf("must be at most %s characters", f.Param())
	}
	return "invalid", "is not valid"
}
