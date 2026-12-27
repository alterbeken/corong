# Architecture

One Go process, one Postgres, and a web app made of static files. This page says how a request
goes through them and where to look for what. The reasons are in [docs/adr](docs/adr).

## The way of a request

```mermaid
flowchart TD
  proxy[Caddy, or a Worker at Cloudflare] --> id[Request ID, log, recover]
  id --> gate[Known proxy? Other site? Body too large?]
  gate --> auth[Session or API key, then the limit per minute]
  auth --> handler[Handler: typed request from openapi.yaml]
  handler --> service[Service: permission, then the transaction]
  service --> domain[Domain: rules without I/O]
  service --> repo[Repo: SQL, always with org_id]
  repo --> db[(PostgreSQL)]
```

- **`internal/http`** knows HTTP and nothing about SQL. Handlers implement an interface that is
  generated from `api/openapi.yaml`. Errors become problem documents in one place,
  `internal/http/problem`.
- **`internal/service`** decides who may do something, before it opens a transaction.
- **`internal/domain`** has the rules: stages, roles, periods, phone numbers. It imports nothing
  from the project.
- **`internal/repo`** has the functions that sqlc makes from `api/db/queries`.

The linter fails if a layer imports one it must not know, see `api/.golangci.yml`.

In the web app every page has a folder in `web/src/features`, and so has every report that is a part
of one. The filters are in the address, so a report can be sent as a link. `web/src/lib/api/session.ts` is the only part that touches tokens.

## Organizations

Everything belongs to an organization, and a session belongs to one organization. The ID comes
from the session and never from the request. Every query filters on it, and foreign keys contain
it, so a lead cannot point to the source of someone else. A test calls every operation with
foreign IDs and compares the rows before and after. More in
[ADR 002](docs/adr/002-sessions-and-tenancy.md), and who may do what in
[docs/authz.md](docs/authz.md).

## Signing in

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant D as Postgres
  B->>A: POST /auth/login
  A->>D: password hash, oldest membership
  A->>D: new session and hash of a refresh token
  A-->>B: access token (15 minutes) and refresh cookie
  B->>A: GET /analytics/overview with the access token
  A->>D: does the session still exist, which role
  A-->>B: report
  Note over B,A: a page is loaded, or the token ran out
  B->>A: POST /auth/refresh with the cookie
  A->>D: mark the token as used, store the next one
  A-->>B: new access token and new cookie
  Note over B,A: a used token comes back
  B->>A: POST /auth/refresh with an old cookie
  A->>D: revoke the session
  A-->>B: 401
```

The access token is only in the memory of the page. The role is not in it, so a change applies to
the next request.

## How leads get in

```mermaid
flowchart LR
  form[Form] --> check
  csv[CSV file] --> preview[Preview, nothing is saved] --> check
  system[Another system] --> key[API key, signature, Idempotency-Key] --> check
  check[Checks for each lead] --> tx[One transaction]
  tx --> leads[(leads)]
  tx --> events[(lead_events)]
```

`lead_events` has one row for each step. `leads` repeats the current stage and the times that lists
and reports need. Notes have a table of their own, `lead_notes`. Both are written in one transaction by the same code, also when the last step is
undone or the time of arrival is corrected. A batch
or a file is saved completely or not at all. More in
[ADR 003](docs/adr/003-leads-and-ingestion.md).

## Reports

Each report is one or two queries on `leads` and `lead_events`, counted when someone asks. There is
no cache and no table of sums. Days and weeks are those of the timezone of the organization. What
each number means is in [docs/analytics.md](docs/analytics.md), and why it is not calculated ahead in
[ADR 009](docs/adr/009-live-queries.md).

## What would change with ten times as much

Today's measurements are for a million leads, 600,000 of them in one organization, and one instance
of the API.

- **The reports break first.** They already miss their target ([numbers](docs/performance.md)).
  With ten million leads I would need sums per day for counts and revenue, corrected when a lead
  moves, and a cheaper way for medians, such as a histogram per day.
- **The search** by a part of a name reads leads until a page is full. It would need a trigram
  index, which makes imports slower.
- **A second instance** of the API needs the limits per minute in a place that both see. The limits
  for uploads and imports would be per instance, which is fine. Nothing else is kept in the process.
- **Imports** would move to a worker with a queue in Postgres. Today they run inside the request, up
  to 20,000 rows.
- **`lead_events`** would be split by month, so that old months can be moved away.
- **Row level security** would come before all of that. With ten times as many customers a forgotten
  filter is ten times as bad.
