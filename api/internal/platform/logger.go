// Package platform wires up the things that talk to the outside world:
// the logger and the database pool.
package platform

import (
	"io"
	"log/slog"

	"github.com/alterbeken/corong/api/internal/config"
)

// NewLogger writes JSON in prod so the log host can index fields, and
// plain text in dev so a terminal stays readable.
func NewLogger(w io.Writer, env config.Env, level slog.Level) *slog.Logger {
	opts := &slog.HandlerOptions{Level: level}
	if env == config.EnvProd {
		return slog.New(slog.NewJSONHandler(w, opts))
	}
	return slog.New(slog.NewTextHandler(w, opts))
}
