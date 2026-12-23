-- pg_stat_statements records per-query timings. The analytics work in
-- docs/performance.md reads from it, so it is on from the first migration.
-- It needs shared_preload_libraries=pg_stat_statements on the server to
-- collect anything; creating the extension alone only adds the view.

-- +goose Up
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

-- +goose Down
DROP EXTENSION IF EXISTS pg_stat_statements;
