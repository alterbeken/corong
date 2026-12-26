// Package repo gives services access to the generated queries and transactions.
package repo

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/alterbeken/corong/api/internal/repo/queries"
)

// The code Postgres gives for a table that does not exist.
const undefinedTable = "42P01"

// Store runs queries on the pool directly, or inside a transaction with InTx.
type Store struct {
	*queries.Queries
	pool *pgxpool.Pool
}

func NewStore(pool *pgxpool.Pool) *Store {
	return &Store{Queries: queries.New(pool), pool: pool}
}

// InTx commits when fn returns nil and rolls back otherwise.
func (s *Store) InTx(ctx context.Context, fn func(q *queries.Queries) error) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		return fn(s.WithTx(tx))
	})
}

// InSnapshot is InTx for several reads that have to agree: none of them sees what
// others commit in between.
func (s *Store) InSnapshot(ctx context.Context, fn func(q *queries.Queries) error) error {
	return pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead}, func(tx pgx.Tx) error {
		return fn(s.WithTx(tx))
	})
}

// Timezones returns the names Postgres can use in AT TIME ZONE. Three entries
// are left out because they are not places: two depend on how the server is set
// up, and Factory stands for "not configured". The view reads files on every
// query, so call this once. It is written by hand because sqlc does not know
// the view.
func (s *Store) Timezones(ctx context.Context) (map[string]bool, error) {
	rows, err := s.pool.Query(ctx,
		"SELECT name FROM pg_timezone_names WHERE name NOT IN ('localtime', 'posixrules', 'Factory')")
	if err != nil {
		return nil, fmt.Errorf("list timezones: %w", err)
	}
	names, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, fmt.Errorf("list timezones: %w", err)
	}
	known := make(map[string]bool, len(names))
	for _, name := range names {
		known[name] = true
	}
	return known, nil
}

// CheckMigrations fails if the database is older than the code. Newer is fine, so
// the previous version of the API still starts after a migration. The table belongs
// to goose, which sqlc does not know.
func (s *Store) CheckMigrations(ctx context.Context, needed int64) error {
	var applied int64
	err := s.pool.QueryRow(ctx, "SELECT coalesce(max(version_id), 0) FROM goose_db_version WHERE is_applied").Scan(&applied)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == undefinedTable {
		err = nil
	}
	if err != nil {
		return fmt.Errorf("read the version of the database: %w", err)
	}
	if applied < needed {
		return fmt.Errorf("the database is at migration %d and this version needs %d, run make migrate first", applied, needed)
	}
	return nil
}

func IsNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
