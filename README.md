# Corong

Corong turns a stream of leads into a funnel you can read in 30 seconds: where
people drop off, which source and which partner convert, and how fast the team
responds. It is built for small service businesses in Indonesia that live on
leads and bookings, such as renovation contractors, billiard halls, clinics and
workshops.

The project is in its first phase. The API can register an organization, sign
people in, keep sessions, and read and change organization settings by role. The
web app has the pages to register and sign in, and shows who belongs to the
organization. Features arrive phase by phase.

## Stack

- API: Go, chi, pgx, sqlc, PostgreSQL 18. Contract in `api/openapi.yaml`, server
  interface generated with oapi-codegen.
- Web: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query,
  react-hook-form with zod. API types generated from the same OpenAPI file.

Why each piece was picked is in [docs/adr/001-stack-and-layout.md](docs/adr/001-stack-and-layout.md).
How sessions and tenant isolation work is in
[docs/adr/002-sessions-and-tenancy.md](docs/adr/002-sessions-and-tenancy.md), and
who may do what in [docs/authz.md](docs/authz.md).

## Running it

Requirements: Docker with Compose, Go 1.27, Node 26, GNU make. On Windows, run
make from Git Bash.

```sh
make dev       # Postgres, API and web in Docker, with live reload
```

Then open http://localhost:5173. The API is on port 8080 and Postgres on 5432,
all bound to localhost. `make dev` applies the migrations first. Ctrl+C stops
it, `make down` removes the containers and keeps the data.

```sh
make install            # Go modules and npm packages, for the targets below
make test               # unit tests, API and web
make test-integration   # Go tests that start their own Postgres in Docker
make lint               # golangci-lint, ESLint, tsc, Prettier
make gen                # query code, Go server and TS client (sqlc runs in Docker)
make shots              # page screenshots at 375, 768 and 1440 px, in web/.shots
make build              # api/bin/api and web/dist
make db-up              # only Postgres
make                    # list every target
```

The dev server also has http://localhost:5173/styleguide with the colors, type and
base components. It is left out of the production build.

To run the API against a Postgres you already have:

```sh
cp .env.example .env              # then set DATABASE_URL and JWT_SECRET
export $(grep -v '^#' .env | xargs)
make migrate
cd api && go run ./cmd/api
```

`GET /healthz` answers while the process is up. `GET /readyz` answers 200 only
when the database responds within 2 seconds, and 503 otherwise.

## License

MIT, see [LICENSE](LICENSE).
