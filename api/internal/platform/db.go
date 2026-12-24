package platform

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// NewPool opens the pool and pings once, so a wrong DATABASE_URL stops the
// process at startup instead of surfacing on the first request.
func NewPool(ctx context.Context, databaseURL string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse database url: %w", err)
	}

	Configure(cfg)

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("create pool: %w", err)
	}

	pingCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return pool, nil
}

// Configure sets what every connection of the API needs.
func Configure(cfg *pgxpool.Config) {
	// Lists have optional filters. A plan made for any combination of them reads
	// every lead of the organization, and Postgres may switch to such a plan
	// after a few runs. Planning each time takes about a millisecond.
	cfg.ConnConfig.RuntimeParams["plan_cache_mode"] = "force_custom_plan"

	// Postgres compiles queries it expects to be expensive, and it overestimates
	// the reports. Compiling some of them takes longer than running them, see
	// docs/performance.md.
	cfg.ConnConfig.RuntimeParams["jit"] = "off"

	// pgx would return times in the timezone of the server.
	cfg.AfterConnect = func(_ context.Context, conn *pgx.Conn) error {
		conn.TypeMap().RegisterType(&pgtype.Type{
			Name: "timestamptz", OID: pgtype.TimestamptzOID, Codec: &pgtype.TimestamptzCodec{ScanLocation: time.UTC},
		})
		return nil
	}
}
