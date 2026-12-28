# Corong

Corong turns a stream of leads into a funnel you can read in 30 seconds: where people drop
off, which source and which partner convert, and how fast the team responds. It is for small
service businesses in Indonesia that live on leads and bookings, such as renovation
contractors, billiard halls, clinics and workshops. The web app is in Indonesian.

![The overview of a quarter: the main figures next to the 92 days before, where leads are held up, how many of them are still open or lost, why they were lost, and what stands out](docs/images/overview.png)

## What it does

- **Reports** for a quarter or some days of it, next to as many days before, for all leads or
  for one source or partner: main figures and funnel, sources and partners side by side, waiting
  time until the first contact, at which hours leads come in, and how many of each week are won
  within 7, 14 and 30 days. The overview also has what was won in the period, whenever those leads
  came in. Every chart can be read as a table, and every page says how it counts.
- **Differences that stand out.** The overview names a source, a partner or a response time
  only if it is far from the rest by more than chance would explain. The rules are written
  down in [docs/analytics.md](docs/analytics.md).
- **Three ways in for leads:** a form, a CSV import with a preview and an error for each row,
  and a signed HTTP endpoint that can be called twice without adding a lead twice.
- **A list of leads** with filters, search and an export as CSV that can be imported again. It says
  how long a new lead has been waiting, and opens a WhatsApp chat if the number was stored.
  Each lead has a timeline of its stages. Its data can be corrected, and its last move undone.
- **Whom to contact today:** promised follow-ups first, then new leads that wait, then those nobody
  wrote to for a week. Each one has its last note next to it, moves on with one button, or is put off
  to another day with two clicks. A lost lead says why.
- **A start without a manual.** The form for the first lead offers the usual sources and asks whether
  phone numbers should be kept.
- **Several people, three roles.** Owners and admins invite by email, manage API keys and see
  in a log who changed what. Someone in several organizations can switch between them.

## How it fits together

```mermaid
flowchart LR
  browser[Browser] -->|pages| web[Static files and proxy<br>Caddy, or a Worker at Cloudflare]
  web -->|/api| api[API<br>Go]
  forms[Forms and other systems] -->|signed leads| web
  api --> db[(PostgreSQL 18)]
  api -->|invites| mail[Mail server]
```

The browser only talks to one address, so the cookie of the session is first-party. The way
of a request, the sign-in and an import are drawn in [ARCHITECTURE.md](ARCHITECTURE.md).

| Piece | Why |
| --- | --- |
| Go, chi | The standard library does most of it, and handlers can be tested without a framework |
| PostgreSQL 18 | Medians, cohorts and days in a timezone are its strength, and it is the only store |
| sqlc, pgx | I write SQL and get typed functions. The reports are the point, so I want to see them |
| OpenAPI with oapi-codegen and openapi-typescript | One file describes the API, both sides are generated from it, and CI fails if they differ |
| React 19, TypeScript, Vite | Known well by many, fast to build, and the output is plain files |
| TanStack Query and Table, React Router | Loading, caching and sorting are solved there, and filters live in the address |
| react-hook-form, zod | Forms that say what is wrong without a round trip |
| Tailwind CSS v4 | Colors and sizes come from one file of tokens |
| Recharts | Line charts. The bars and grids are plain HTML |
| Docker Compose, testcontainers | The same Postgres for development and tests |

The longer reasons are in [docs/adr](docs/adr).

## Running it

Requirements: Docker with Compose, Go 1.27, Node 26, GNU make. On Windows, run make from Git
Bash.

```sh
make demo      # everything in Docker, with two demo organizations and 50,000 leads
```

Then open http://localhost:5173 and sign in with an account that `make demo` prints. The API
is on port 8080, Postgres on 5432 and [Mailpit](https://mailpit.axllent.org) on 8025, all bound
to localhost. No email leaves the machine: Mailpit shows them all on http://localhost:8025.
`make dev` starts the same without demo data. Both apply the migrations first. Ctrl+C stops
it, `make down` removes the containers and keeps the data.

```sh
make install            # Go modules and npm packages, for the targets below
make lint               # golangci-lint, ESLint, tsc, Prettier
make gen                # query code, Go server and TS client (sqlc runs in Docker)
make shots              # page screenshots at 375, 768 and 1440 px, in web/.shots
make build              # api/bin/api and web/dist
make seed               # the demo data alone; SEEDFLAGS=-scale=large for 1,000,000 leads
make db-up              # only Postgres
make                    # list every target
```

The dev server also has http://localhost:5173/styleguide with the colors, type, base
components and charts. It is left out of the production build.

To run the API against a Postgres you already have:

```sh
cp .env.example .env              # then set DATABASE_URL and the two secrets
export $(grep -v '^#' .env | xargs)
make migrate
cd api && go run ./cmd/api
```

Without `SMTP_ADDR` this works in dev, except for inviting people. Outside dev the API only
starts without a mail server if registration is closed.

`GET /healthz` answers while the process is up. `GET /readyz` answers 200 only when the
database responds within 2 seconds, and 503 otherwise.

To put a free demo online, with pages at Cloudflare, the API at Vercel and the database at
Neon, follow [docs/deploy.md](docs/deploy.md). It also says how to go back to an earlier
version. A workflow makes the demo data new every week, so its follow-ups are never all overdue.

## Tests

```sh
make test               # unit tests, API and web
make test-integration   # Go tests that start their own Postgres in Docker
make e2e                # browser tests against the production build, also for accessibility and the CSP
make lighthouse         # Lighthouse scores of a production build
make loadtest           # k6 against a running API, see docs/performance.md
```

The tests I would look at first:

- Every number of the reports is checked against 14 leads that can be counted by hand
  (`api/internal/http/handler/analytics_integration_test.go`).
- One test calls every operation in `openapi.yaml` with the IDs of another organization
  (`isolation_integration_test.go`), another one as a shared read-only account
  (`shared_viewer_integration_test.go`). Both read the operations from the file, so a new one
  is included without anybody thinking of it.

## What the data says

**The demo data is made up, and I put these patterns in on purpose.** They show what the
reports can find, not how real businesses behave. What is planted, and how strongly, is in
[docs/seed-design.md](docs/seed-design.md). The pictures show the renovation business from 30
May to 25 November 2026, next to the 180 days before. The data goes on for another month, so
most of these leads have an outcome.

**The channel with the most leads brings the fewest customers for them.** Instagram ads
brought 2,783 leads, more than any other source, and 164 of them were won, or 5.9%. Referrals
brought less than half as many leads and half as many customers again: 247 of 1,013, or 24.4%.

![Sources: leads, win rate and revenue, and a sentence about the source that stands out](docs/images/sources.png)

**One partner loses leads, and answers late.** Bangun Selaras wins 9.4% of its leads, the
other three 12.9 to 13.7%. Half of its leads wait 8.5 hours or longer for the first contact,
those of the others 76 to 97 minutes. The report shows both side by side. It cannot say that
one is the reason for the other. Here I know, because I made it so.

![Partners: Bangun Selaras has the longest waiting time and the lowest win rate](docs/images/partners.png)

**Speed pays.** Of the leads contacted after 5 minutes to an hour, 17% were won. Between four
hours and a day it is 9.6%, and after that 6.3%. The first row looks like an exception, with
7.7% for less than 5 minutes. It is 26 leads, too few to say anything, which is why the number
of leads is next to every rate.

![Win rate by waiting time](docs/images/speed.png)

**A campaign that doubled the leads and made the business look worse.** From 17 August to 9
September an ad campaign brought the leads from 929 to 1,894, compared with the 24 days before.
Won leads went from 126 to 172, and the win rate fell from 13.6% to 9.1%. Whoever only looks at
leads sees a success, whoever only looks at the rate a failure. The breakdown shows that almost
all of the new leads came from ads, of which 4.7% were won.

![Sources during the campaign: five times as many leads from ads](docs/images/campaign.png)

The same figures come out of `go run ./cmd/seed -seed=1 -until=2026-12-26`, and
`npm run docs-images` in `web/` takes the pictures.

**Who has to be called today** is not about a period. It is the other view of the list of leads:

![Whom to contact: overdue follow-ups with the button for the next stage](docs/images/contact.png)

How each number is counted, which leads belong to a period and why there are two win rates is
in [docs/analytics.md](docs/analytics.md). The queries are in
[api/db/queries/analytics.sql](api/db/queries/analytics.sql).

## Where things are

```
api/
  openapi.yaml      the contract, both sides are generated from it
  cmd/              api and seed
  db/               migrations and queries
  internal/         domain (rules), service (permissions, transactions), repo (SQL), http
web/
  src/features/     one folder per page or report
  src/components/   shared parts, all in the styleguide
  worker/           the proxy at Cloudflare
  e2e/              browser tests and screenshots
loadtest/           k6
docs/               reports, performance, roles, threats, deploy, decisions
```

## Limits

- **Reports are slow with a million leads.** My target was 300 ms for p95. In the load test it
  is missed by a lot: 3.8 s for all reports with one reader and 4.8 s with ten, on a laptop that
  ran everything at once. One request at a time for 30 days stays below 300 ms. With the 50,000
  leads of the demo it does not show. The measurements are in
  [docs/performance.md](docs/performance.md), and why I count live anyway in
  [docs/adr/009-live-queries.md](docs/adr/009-live-queries.md).
- **Not ready for strangers to register.** Nobody has to confirm their email address, a
  forgotten password cannot be reset, and invites have no limit per day. Registration can be
  closed, and in the demo it is.
- Moves are undone from the last one back. The time of an earlier step cannot be corrected on
  its own.
- An import does not update leads. Its file can only be imported again once all of its leads were
  deleted, which the page of the import does at once.
- Nothing reminds anybody. Whom to contact is there for those who open the page.
- Organizations are kept apart by the queries, by foreign keys and by tests. Row level security
  in Postgres would be a second wall and is not there yet.
- Limits per minute are counted in the memory of one process. A second one would double them.
- Old sessions, and leads after some years, are never deleted.
- A free demo sleeps, and the first visitor waits until it has started. The page says so meanwhile.
- I have not tried it with a screen reader, on a real phone, in Firefox or in Safari. The browser
  tests run in Chromium, with automatic checks for accessibility.

What I thought about security, and what is still open, is in
[docs/threat-model.md](docs/threat-model.md). To report a problem see [SECURITY.md](SECURITY.md).

## What could come next

- Confirming an email address, resetting a password and a limit of invites per day, in that
  order. Registration can open after that.
- Fewer parallel workers per report and fewer reports at once, measured where it runs. If that
  is not enough, sums per day.
- Row level security, a job that deletes what is old, and imports in the background.
- The description of the API as a web page. For now it is
  [api/openapi.yaml](api/openapi.yaml).
- A forecast of the leads per week, with its error next to it.

A business that relied on this would also need backups that someone has restored once, alerts
when the API fails, and more than one instance.

## License

MIT, see [LICENSE](LICENSE). [CONTRIBUTING.md](CONTRIBUTING.md) has the short version of how I
work on it, [CHANGELOG.md](CHANGELOG.md) what changed.
