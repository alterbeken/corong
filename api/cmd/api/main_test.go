package main

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestDoesNotStartWithoutAppEnv(t *testing.T) {
	// Nothing listens there, so a start that got past the configuration fails
	// with another error.
	t.Setenv("DATABASE_URL", "postgres://127.0.0.1:1/corong")
	t.Setenv("JWT_SECRET", strings.Repeat("s", 32))
	t.Setenv("DATA_SECRET", strings.Repeat("d", 32))

	t.Setenv("APP_ENV", "")
	assert.ErrorContains(t, run(), "APP_ENV: required")

	t.Setenv("APP_ENV", "dev")
	assert.ErrorContains(t, run(), "ping database", "with APP_ENV it gets as far as the database")
}
