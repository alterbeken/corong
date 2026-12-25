// Package config reads the API's settings from the environment once, at startup.
package config

import (
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

type Env string

// HS256 wants a key at least as long as its output. The same goes for the
// HMACs made with the data secret.
const minSecretLen = 32

// The values in docker-compose.yml. They are public, so anyone could sign
// tokens and requests for a deployment that copied them.
const (
	localJWTSecret  = "local-stack-only-local-stack-only-0000"
	localDataSecret = "local-stack-only-local-stack-only-1111"

	localDatabasePassword = "corong"
)

const (
	EnvDev  Env = "dev"
	EnvProd Env = "prod"
)

type Config struct {
	Env             Env
	HTTPAddr        string
	DatabaseURL     string
	JWTSecret       []byte
	DataSecret      []byte
	ImportMaxRows   int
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
		Env:      Env(get("APP_ENV", "")),
		HTTPAddr: get("HTTP_ADDR", ":8080"),
	}

	// No default: a deployment that forgot it would run as dev and accept the
	// public secrets.
	switch cfg.Env {
	case EnvDev, EnvProd:
	case "":
		problems = append(problems, fmt.Sprintf("APP_ENV: required, %q or %q", EnvDev, EnvProd))
	default:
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
	default:
		// The driver finds the password wherever it may be, in the URL, among its
		// parameters or in PGPASSWORD. Its error stays out, it can quote the URL.
		conn, err := pgconn.ParseConfig(cfg.DatabaseURL)
		if err != nil {
			problems = append(problems, "DATABASE_URL: must be a valid Postgres connection URL")
		} else if cfg.Env != EnvDev && conn.Password == localDatabasePassword {
			problems = append(problems, "DATABASE_URL: must not have the password from docker-compose.yml outside dev")
		}
	}

	secret := func(key string) []byte {
		value := get(key, "")
		switch n := len(value); {
		case n == 0:
			problems = append(problems, key+": required")
		case n < minSecretLen:
			problems = append(problems, fmt.Sprintf("%s: must be at least %d bytes, got %d", key, minSecretLen, n))
		case cfg.Env != EnvDev && (value == localJWTSecret || value == localDataSecret):
			problems = append(problems, key+": must not be a value from docker-compose.yml outside dev")
		}
		return []byte(value)
	}
	cfg.JWTSecret = secret("JWT_SECRET")
	cfg.DataSecret = secret("DATA_SECRET")
	if len(cfg.DataSecret) > 0 && string(cfg.DataSecret) == string(cfg.JWTSecret) {
		problems = append(problems, "DATA_SECRET: must not be the same as JWT_SECRET")
	}

	rows, err := strconv.Atoi(get("IMPORT_MAX_ROWS", "20000"))
	if err != nil || rows < 1 {
		problems = append(problems, "IMPORT_MAX_ROWS: must be a whole number above 0, such as 20000")
	}
	cfg.ImportMaxRows = rows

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
