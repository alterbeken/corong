# Corong

Corong turns a stream of leads into a funnel you can read in 30 seconds: where
people drop off, which source and which partner convert, and how fast the team
responds. It is built for small service businesses in Indonesia that live on
leads and bookings, such as renovation contractors, billiard halls, clinics and
workshops.

Features arrive phase by phase. So far an organization can register, sign in,
keep a list of its lead sources and partners, and get leads in by form, by CSV
import with a preview, or from another system through a signed HTTP endpoint.
Leads can be filtered and searched, and each has a timeline of its stages. The
reports show the last 30 days next to the 30 before them, for all leads or for one
source or partner: the main figures, the funnel, how long leads wait for a first
contact, sources and partners side by side, at which hours leads come in, and how many
of each week are won within 7, 14 and 30 days. The overview also names the differences
between sources, partners and response times that are far larger than chance. Owners and
admins invite people by email, change their roles, manage API keys and see in a log who
changed what. Someone who belongs to several organizations can switch between them.

## Stack

- API: Go, chi, pgx, sqlc, PostgreSQL 18. Contract in `api/openapi.yaml`, server
  interface generated with oapi-codegen.
- Web: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query
  and Table, react-hook-form with zod, Recharts. API types generated from the same OpenAPI file.

Why each piece was picked is in [docs/adr/001-stack-and-layout.md](docs/adr/001-stack-and-layout.md).
How sessions and tenant isolation work is in
[docs/adr/002-sessions-and-tenancy.md](docs/adr/002-sessions-and-tenancy.md), how
leads get in and why their history is kept as events in
[docs/adr/003-leads-and-ingestion.md](docs/adr/003-leads-and-ingestion.md), what
the numbers in the reports mean in [docs/analytics.md](docs/analytics.md), how fast
the reports are in [docs/performance.md](docs/performance.md), who may do what in
[docs/authz.md](docs/authz.md), which limits and browser headers there are in
[docs/adr/004-limits-and-headers.md](docs/adr/004-limits-and-headers.md), and how
invites and email work in
[docs/adr/005-members-and-invites.md](docs/adr/005-members-and-invites.md).

## Running it

Requirements: Docker with Compose, Go 1.27, Node 26, GNU make. On Windows, run
make from Git Bash.

```sh
make demo      # everything in Docker, with two demo organizations and 50,000 leads
```

Sign in with an account that `make demo` prints. `make dev` starts the same
without demo data. What the demo data contains, and which findings are planted in
it, is in [docs/seed-design.md](docs/seed-design.md).

Then open http://localhost:5173. The API is on port 8080, Postgres on 5432 and
[Mailpit](https://mailpit.axllent.org) on 8025, all bound to localhost. No email
leaves the machine: Mailpit shows them all on http://localhost:8025. Both apply the migrations first. Ctrl+C stops
it, `make down` removes the containers and keeps the data.

```sh
make install            # Go modules and npm packages, for the targets below
make test               # unit tests, API and web
make test-integration   # Go tests that start their own Postgres in Docker
make lint               # golangci-lint, ESLint, tsc, Prettier
make gen                # query code, Go server and TS client (sqlc runs in Docker)
make shots              # page screenshots at 375, 768 and 1440 px, in web/.shots
make e2e                # browser tests, also for accessibility and the CSP, against the production build
make lighthouse         # Lighthouse scores of a production build, see docs/performance.md
make build              # api/bin/api and web/dist
make seed               # the demo data alone; SEEDFLAGS=-scale=large for 1,000,000 leads
make db-up              # only Postgres
make                    # list every target
```

The dev server also has http://localhost:5173/styleguide with the colors, type,
base components and charts. It is left out of the production build.

To run the API against a Postgres you already have:

```sh
cp .env.example .env              # then set DATABASE_URL and the two secrets
export $(grep -v '^#' .env | xargs)
make migrate
cd api && go run ./cmd/api
```

Without `SMTP_ADDR` this works in dev, except for inviting people. Outside dev the
API does not start without a mail server.

`GET /healthz` answers while the process is up. `GET /readyz` answers 200 only
when the database responds within 2 seconds, and 503 otherwise.

## License

MIT, see [LICENSE](LICENSE).
