package repo

import (
	"errors"

	"github.com/jackc/pgx/v5/pgconn"
)

// Violates reports whether err comes from this constraint or unique index.
func Violates(err error, constraint string) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.ConstraintName == constraint
}
