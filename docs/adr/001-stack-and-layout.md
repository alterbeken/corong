# 001. Stack and repository layout

Status: accepted, December 2026

## Context

Corong is a multi-tenant analytics app built and maintained by one person. The
hard part is the SQL behind the funnel, speed and cohort numbers, not the
request handling. I want a stack I can read end to end, that runs on free
hosting tiers, and where every layer can be explained in a few sentences.

## Decision

**One repository, two apps.** `api/` is a Go module, `web/` is a Vite app. They
share one contract, `api/openapi.yaml`, and one Makefile. A change that touches
the API and the screen that uses it lands in one commit.

**Go with chi and net/http, no framework.** chi adds routing and middleware
composition on top of the standard library and nothing else. Handlers are plain
`http.Handler`s, so tests call them through `httptest` with no framework setup.

**The OpenAPI file is the source of truth.** oapi-codegen generates the Go
server interface in strict mode: each handler takes a typed request and returns
one of the response types the spec allows, so a success response always has the
shape the spec gives it. Errors take another route: handlers return a domain
error and one function maps it to a status, so the compiler does not check
error statuses against the spec. openapi-typescript generates the web client types from
the same file. `make gen-check` fails CI when either side is stale.

**Errors are RFC 9457 problem documents.** Every error response, including 404,
405 and recovered panics, goes through `internal/http/problem`. Driver and
internal errors are logged with the request ID and never sent to the client.

**Layering is checked, not just written down.** depguard in `.golangci.yml`
fails the lint if `domain` imports anything from the project, if `service` or
`repo` import `http`, or if anything outside `cmd/` and `internal/http` imports
`internal/http`.

**PostgreSQL 18, not 19.** 19.0 came out in November 2026 (as of December
2026, according to endoflife.date). Hosted Postgres
providers usually offer a new major some months after release, and 18 already
has the one feature I was waiting for, a built-in `uuidv7()`. I will move to 19
once the host I deploy to supports it.

**The browser only talks to its own origin.** The web app calls `/api/...`. In
dev, Vite proxies that to the Go server; in production the host does the same.
The refresh token will live in an httpOnly cookie, and keeping the API
same-origin means that cookie is first-party. Browsers that block third-party
cookies (Safari, Firefox) would otherwise drop it.

**Dev tools are pinned in one place.** goose, golangci-lint and govulncheck run
through `go run tool@version`, with the versions at the top of the Makefile.
They are not in `api/go.mod`, so the API's dependency list only contains what
the API itself uses. oapi-codegen is the exception: it is a `tool` in `go.mod`
because `go generate` calls it from inside the module.

**The dev stack syncs files instead of bind mounting them.** `make dev` runs
Compose in watch mode, which copies changed files into the containers. File
events do not cross a bind mount from Windows, so air and Vite would need
polling to notice an edit.

**Tests that need Postgres sit behind a build tag.** `make test` stays fast and
works without Docker. `make test-integration` sets the `integration` tag and
starts a throwaway Postgres with testcontainers, using the image from
`docker-compose.yml`.

**TypeScript 6 and ESLint 9 on the web side.** TypeScript 7 came out in July
2026 and ESLint 10 in February 2026 (as of December 2026, according to npm).
typescript-eslint supports TypeScript only up to 6.0, and type-aware lint rules
matter more to me than a faster compiler. eslint-plugin-jsx-a11y does not
support ESLint 10 yet, and I want its accessibility rules. I will revisit both
when the plugins catch up.

**The first migration only enables `pg_stat_statements`.** It is the tool I use
to measure the analytics queries later, and it keeps tables out of the
foundation phase: the schema arrives with the features that need it.

## Consequences

- Two code generators to keep in sync. The CI check makes drift visible instead
  of silent.
- `go run tool@version` downloads and builds each tool on first use, which is
  slow once and cached afterwards.
- Hosting has to support a path-based proxy or a shared parent domain for the
  API. That narrows the choice a little and is settled before deploy.
- `go test -race` needs cgo. It runs in CI on Linux; on a Windows machine
  without a C compiler the local tests run without it.
