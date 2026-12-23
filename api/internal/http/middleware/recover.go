package middleware

import (
	"errors"
	"log/slog"
	"net/http"
	"runtime/debug"

	"github.com/alterbeken/corong/api/internal/http/problem"
)

// Recover turns a panic into a 500 problem response and logs the stack.
// http.ErrAbortHandler is re-raised because net/http uses it on purpose to
// drop a connection.
func Recover(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				v := recover()
				if v == nil {
					return
				}
				if err, ok := v.(error); ok && errors.Is(err, http.ErrAbortHandler) {
					panic(v)
				}
				logger.ErrorContext(r.Context(), "panic",
					slog.String("request_id", RequestIDFrom(r.Context())),
					slog.Any("panic", v),
					slog.String("stack", string(debug.Stack())),
				)
				problem.Write(w, problem.New(http.StatusInternalServerError, ""))
			}()
			next.ServeHTTP(w, r)
		})
	}
}
