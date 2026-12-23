// Package repo gives services access to the generated queries and transactions.
package repo

import (
	"context"
	"errors"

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

// TimezoneExists is written by hand because sqlc does not know the system view.
func (s *Store) TimezoneExists(ctx context.Context, name string) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = $1)", name).Scan(&exists)
	return exists, err
}

func IsNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
