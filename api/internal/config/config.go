// Package config reads the API's settings from the environment once, at startup.
package config

import (
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"strings"
	"time"
)

type Env string

// HS256 wants a key at least as long as its output.
const minJWTSecretLen = 32

// The value in docker-compose.yml. It is public, so anyone could sign tokens
// for a deployment that copied it.
const localJWTSecret = "local-stack-only-local-stack-only-0000"

const (
	EnvDev  Env = "dev"
	EnvProd Env = "prod"
)

type Config struct {
	Env             Env
	HTTPAddr        string
	DatabaseURL     string
	JWTSecret       []byte
	LogLevel        slog.Level
	ShutdownTimeout time.Duration
}

// Load builds a Config from getenv, usually os.Getenv. It reports every
// missing or invalid variable in one error instead of stopping at the first,
// so a broken deploy can be fixed in one pass.
func Load(getenv func(string) string) (Config, error) {
	var problems []string
	get := func(key, fallback string) string {
		if v := strings.TrimSpace(getenv(key)); v != "" {
			return v
		}
		return fallback
	}

	cfg := Config{
		Env:      Env(get("APP_ENV", string(EnvDev))),
		HTTPAddr: get("HTTP_ADDR", ":8080"),
	}

	if cfg.Env != EnvDev && cfg.Env != EnvProd {
		problems = append(problems, fmt.Sprintf("APP_ENV: must be %q or %q, got %q", EnvDev, EnvProd, cfg.Env))
	}

	if _, _, err := net.SplitHostPort(cfg.HTTPAddr); err != nil {
		problems = append(problems, fmt.Sprintf("HTTP_ADDR: %v", err))
	}

	cfg.DatabaseURL = get("DATABASE_URL", "")
	switch u, err := url.Parse(cfg.DatabaseURL); {
	case cfg.DatabaseURL == "":
		problems = append(problems, "DATABASE_URL: required")
	case err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql"):
		problems = append(problems, "DATABASE_URL: must be a postgres:// URL")
	}

	cfg.JWTSecret = []byte(get("JWT_SECRET", ""))
	switch n := len(cfg.JWTSecret); {
	case n == 0:
		problems = append(problems, "JWT_SECRET: required")
	case n < minJWTSecretLen:
		problems = append(problems, fmt.Sprintf("JWT_SECRET: must be at least %d bytes, got %d", minJWTSecretLen, n))
	case cfg.Env == EnvProd && string(cfg.JWTSecret) == localJWTSecret:
		problems = append(problems, "JWT_SECRET: must not be the value from docker-compose.yml in prod")
	}

	if err := cfg.LogLevel.UnmarshalText([]byte(get("LOG_LEVEL", "info"))); err != nil {
		problems = append(problems, "LOG_LEVEL: must be debug, info, warn or error")
	}

	timeout, err := time.ParseDuration(get("SHUTDOWN_TIMEOUT", "15s"))
	switch {
	case err != nil:
		problems = append(problems, "SHUTDOWN_TIMEOUT: must be a duration such as 15s")
	case timeout <= 0:
		problems = append(problems, "SHUTDOWN_TIMEOUT: must be positive")
	}
	cfg.ShutdownTimeout = timeout

	if len(problems) > 0 {
		return Config{}, errors.New("invalid configuration:\n  " + strings.Join(problems, "\n  "))
	}
	return cfg, nil
}
