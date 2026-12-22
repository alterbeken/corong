# Corong

Corong turns a stream of leads into a funnel you can read in 30 seconds: where
people drop off, which source and which partner convert, and how fast the team
responds. It is built for small service businesses in Indonesia that live on
leads and bookings, such as renovation contractors, billiard halls, clinics and
workshops.

The project is in its first phase. What exists today is the foundation: an API
with health checks, a web app that reports whether the API is reachable, and the
tooling around them. Features arrive phase by phase.

## Stack

- API: Go, chi, pgx, PostgreSQL 18. Contract in `api/openapi.yaml`, server
  interface generated with oapi-codegen.
- Web: React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query. API types
  generated from the same OpenAPI file.

Why each piece was picked is in [docs/adr/001-stack-and-layout.md](docs/adr/001-stack-and-layout.md).

## Running it

Requirements: Go 1.27, Node 26, GNU make. On Windows, run make from Git Bash.

```sh
make install   # Go modules and npm packages
make test      # unit tests, API and web
make lint      # golangci-lint, ESLint, tsc, Prettier
make build     # api/bin/api and web/dist
make           # list every target
```

To run the API against a Postgres you already have:

```sh
cp .env.example .env              # then edit DATABASE_URL
export $(grep -v '^#' .env | xargs)
make migrate
cd api && go run ./cmd/api
```

`GET /healthz` answers while the process is up. `GET /readyz` answers 200 only
when the database responds within 2 seconds, and 503 otherwise.

## License

MIT, see [LICENSE](LICENSE).
