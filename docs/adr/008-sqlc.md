# 008. SQL by hand, Go from sqlc

Status: accepted, December 2026. I wrote it down after the fact, the choice is from the
first week.

## Context

The reports are the point of this project, and they are SQL: medians, funnels, weekly
cohorts, days in the timezone of a business. The rest is ordinary reading and writing. Every
query on the data of an organization has to filter on it.

## Decision

**I write SQL files, and sqlc makes typed Go functions of them.** The queries are in
`api/db/queries`, the result in `api/internal/repo/queries`. sqlc checks them against the
migrations, so a renamed column fails in `make gen` and not at a customer.

An ORM would save typing for the simple half and get in the way of the other one. I would
write the reports as strings anyway, without a check. And I want to paste a query into
`EXPLAIN` as it is, which is how most of [performance.md](../performance.md) came about.

pgx is used directly by the seed, for two questions about Postgres itself at the start (the
timezones it knows and the last migration), and in tests.

## Consequences

- Filters that may be missing are written as `$1 IS NULL OR column = $1`. Postgres keeps a
  bad plan for these if it may reuse plans, so the API plans every query anew. See
  [003](003-leads-and-ingestion.md).
- Two queries that differ in one line are two queries. The breakdown by source and the one by
  partner are an example.
- sqlc runs from its Docker image, so `make gen` needs Docker.
- Nothing stops a query from forgetting `org_id`. `TestPostgresTenantIsolation` looks for that.
