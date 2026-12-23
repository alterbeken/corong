// Package repo gives services access to the generated queries and transactions.
package repo

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/alterbeken/corong/api/internal/repo/queries"
)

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

func IsNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
