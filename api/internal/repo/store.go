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

func IsNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
