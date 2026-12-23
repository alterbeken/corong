//go:build integration

// Package testdb gives integration tests a migrated Postgres.
package testdb

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/alterbeken/corong/api/internal/platform"
)

// Image is the same as in docker-compose.yml.
const Image = "postgres:18.7-trixie"

const template = "corong_template"

// One server per test binary. Ryuk, the testcontainers sidecar, removes it when
// the process ends.
var start = sync.OnceValues(startServer)

// New returns a pool on a fresh database with every migration applied. Each test
// gets its own copy of a template, so tests cannot see each other's rows.
func New(t *testing.T) *pgxpool.Pool {
	t.Helper()
	adminURL, err := start()
	require.NoError(t, err)

	name := "test_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	require.NoError(t, execOnce(t.Context(), adminURL, "CREATE DATABASE "+name+" TEMPLATE "+template))

	cfg, err := pgxpool.ParseConfig(adminURL)
	require.NoError(t, err)
	cfg.ConnConfig.Database = name
	platform.ReadTimesAsUTC(cfg)
	pool, err := pgxpool.NewWithConfig(t.Context(), cfg)
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	return pool
}

func startServer() (string, error) {
	version := os.Getenv("GOOSE_VERSION")
	if version == "" {
		return "", errors.New("GOOSE_VERSION is not set, run these tests with make test-integration")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()

	server, err := postgres.Run(ctx, Image, postgres.WithDatabase(template), postgres.BasicWaitStrategies())
	if err != nil {
		return "", fmt.Errorf("start postgres: %w", err)
	}
	templateURL, err := server.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		return "", err
	}
	if err := migrate(ctx, version, templateURL); err != nil {
		return "", err
	}
	// Connect elsewhere from here on: a template cannot be copied while in use.
	return strings.Replace(templateURL, "/"+template+"?", "/postgres?", 1), nil
}

// migrate runs the same goose version as make migrate. It is started as a
// command so that goose stays out of go.mod.
func migrate(ctx context.Context, version, databaseURL string) error {
	_, file, _, _ := runtime.Caller(0)
	dir := filepath.Join(filepath.Dir(file), "..", "..", "db", "migrations")

	//nolint:gosec // the arguments come from the Makefile and the test container
	cmd := exec.CommandContext(ctx, "go", "run", "github.com/pressly/goose/v3/cmd/goose@"+version,
		"-dir", dir, "postgres", databaseURL, "up")
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("migrate: %w\n%s", err, out)
	}
	return nil
}

func execOnce(ctx context.Context, databaseURL, sql string) error {
	conn, err := pgx.Connect(ctx, databaseURL)
	if err != nil {
		return err
	}
	defer func() { _ = conn.Close(context.WithoutCancel(ctx)) }()
	_, err = conn.Exec(ctx, sql)
	return err
}
