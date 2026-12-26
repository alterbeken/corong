package handler

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/go-playground/validator/v10"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/oapi"
)

func newValidator() *validator.Validate {
	v := validator.New(validator.WithRequiredStructEnabled())
	// Fails only for an empty tag name or a nil function.
	_ = v.RegisterValidation("singleline", singleLine)
	// A field that is emptied has nothing to check.
	v.RegisterCustomTypeFunc(patched[string], domain.Patch[string]{})
	v.RegisterCustomTypeFunc(patched[int64], domain.Patch[int64]{})
	v.RegisterTagNameFunc(func(f reflect.StructField) string {
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		return name
	})
	return v
}

func patched[T any](f reflect.Value) any {
	var empty T
	p, _ := f.Interface().(domain.Patch[T])
	return valueOr(p.Value, empty)
}

// singleLine accepts text with at least one visible character and no control
// characters. Postgres refuses a NUL byte and broken UTF-8, and a name has no
// use for the rest.
func singleLine(f validator.FieldLevel) bool {
	s := f.Field().String()
	return utf8.ValidString(s) && strings.TrimSpace(s) != "" && !strings.ContainsFunc(s, unicode.IsControl)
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
	case "required":
		return "required", "is required"
	case "singleline":
		if strings.TrimSpace(fmt.Sprint(f.Value())) == "" {
			return "required", "is required"
		}
		return "invalid", "must not contain control characters"
	case "email":
		return "invalid_email", "must be an email address"
	case "min":
		switch f.Kind() {
		case reflect.String:
			return "too_short", fmt.Sprintf("must be at least %s characters", f.Param())
		case reflect.Slice:
			return "too_few", fmt.Sprintf("must have at least %s entries", f.Param())
		}
		return "out_of_range", "must be at least " + f.Param()
	case "max":
		switch f.Kind() {
		case reflect.String:
			return "too_long", fmt.Sprintf("must be at most %s characters", f.Param())
		case reflect.Slice:
			return "too_many", fmt.Sprintf("must have at most %s entries", f.Param())
		}
		return "out_of_range", "must be at most " + f.Param()
	}
	return "invalid", "is not valid"
}
