//go:build integration

package handler

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/alterbeken/corong/api/internal/platform"
)

// Same image as docker-compose.yml.
const postgresImage = "postgres:18.7-trixie"

func TestReadyzFollowsPostgres(t *testing.T) {
	ctx := t.Context()
	db, err := postgres.Run(ctx, postgresImage, postgres.BasicWaitStrategies())
	testcontainers.CleanupContainer(t, db)
	require.NoError(t, err)

	url, err := db.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)
	pool, err := platform.NewPool(ctx, url)
	require.NoError(t, err)
	t.Cleanup(pool.Close)

	rec := serve(t, pool, http.MethodGet, "/readyz")
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "ok", decode(t, rec)["status"])

	grace := 10 * time.Second
	require.NoError(t, db.Stop(ctx, &grace))

	start := time.Now()
	rec = serve(t, pool, http.MethodGet, "/readyz")
	assert.Less(t, time.Since(start), readyTimeout+time.Second)
	assert.Equal(t, http.StatusServiceUnavailable, rec.Code)
	assert.Equal(t, "application/problem+json", rec.Header().Get("Content-Type"))
	assert.Equal(t, "database did not answer", decode(t, rec)["detail"])
}
