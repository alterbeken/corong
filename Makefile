# Single entry point for dev tasks. On Windows, run make from Git Bash.

GOOSE_VERSION         := v3.30.2
GOLANGCI_LINT_VERSION := v2.16.0
GOVULNCHECK_VERSION   := v1.11.0
GITLEAKS_VERSION      := v8.30.1
SQLC_VERSION          := 1.31.1
LIGHTHOUSE_VERSION    := 13.9.1
K6_VERSION            := 2.4.0

GOOSE         := go run github.com/pressly/goose/v3/cmd/goose@$(GOOSE_VERSION)
GOLANGCI_LINT := go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@$(GOLANGCI_LINT_VERSION)
GOVULNCHECK   := go run golang.org/x/vuln/cmd/govulncheck@$(GOVULNCHECK_VERSION)
GITLEAKS      := go run github.com/zricethezav/gitleaks/v8@$(GITLEAKS_VERSION)

# From its image: building sqlc from source pulls in several database engines.
# MSYS_NO_PATHCONV stops Git Bash from rewriting /src into a Windows path.
SQLC := MSYS_NO_PATHCONV=1 docker run --rm --user "$$(id -u):$$(id -g)" -v "$(CURDIR)/api:/src" -w /src sqlc/sqlc:$(SQLC_VERSION)

# The database in docker-compose.yml, as seen from the host.
LOCAL_DATABASE_URL := postgres://corong:corong@localhost:5432/corong?sslmode=disable

MIGRATIONS := db/migrations
GENERATED  := api/internal/repo/queries api/internal/http/oapi/oapi.gen.go web/src/lib/api/schema.gen.ts

# Spelled with character classes so the pattern does not match this file.
HISTORY_PATTERN := cl[a]ude|anthr[o]pic|op[e]nai|chatg[p]t|cop[i]lot|gem[i]ni|curs[o]r (ai|ide)|\.curs[o]r|co-auth[o]red-by|gener[a]ted (with|by)
TREE_PATTERN    := cl[a]ude|anthr[o]pic|chatg[p]t|cop[i]lot|as an [a]i|gener[a]ted by

.DEFAULT_GOAL := help

.PHONY: help
help: ## List targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-16s %s\n", $$1, $$2}'

.PHONY: install
install: ## Download Go modules and install web packages
	cd api && go mod download
	cd web && npm ci

# Always migrates the compose database, even if DATABASE_URL points elsewhere.
.PHONY: dev
dev: db-up ## Migrate the local database, then run everything with live reload
	$(MAKE) migrate DATABASE_URL='$(LOCAL_DATABASE_URL)'
	docker compose up --build --watch

# Runs in the API container, which has the database URL and secrets of the
# local stack. SEEDFLAGS=-scale=large makes a million leads.
.PHONY: seed
seed: db-up ## Add two demo organizations to the local database, once
	docker compose run --rm --build api go run ./cmd/seed $(SEEDFLAGS)

.PHONY: demo
demo: db-up ## Migrate, add the demo data and start everything
	$(MAKE) migrate DATABASE_URL='$(LOCAL_DATABASE_URL)'
	$(MAKE) seed
	docker compose up --build

# For the server from docs/deploy.md. Its secrets stay in a file git ignores instead
# of the history of the shell. Example: make deployed-seed SEEDFLAGS=-replace
DEPLOYED := set -a && . ./deploy.local && set +a && export APP_ENV=prod

.PHONY: deployed-migrate
deployed-migrate: ## Apply migrations to the database named in deploy.local
	@$(DEPLOYED) && $(MAKE) migrate

.PHONY: deployed-migrate-down
deployed-migrate-down: ## Roll back the last migration there
	@$(DEPLOYED) && $(MAKE) migrate-down

.PHONY: deployed-seed
deployed-seed: ## Add the demo there, or renew it with SEEDFLAGS=-replace
	@$(DEPLOYED) && cd api && go run ./cmd/seed $(SEEDFLAGS)

.PHONY: db-up
db-up: ## Start only Postgres and wait until it accepts connections
	docker compose up --detach --wait db

.PHONY: down
down: ## Stop the local stack, keeping the database volume
	docker compose down

.PHONY: sqlc
sqlc: ## Regenerate Go code from api/db/queries
	$(SQLC) generate

.PHONY: gen
gen: sqlc ## Regenerate query code, the Go server and the TS client
	cd api && go generate ./...
	cd web && npm run gen

.PHONY: gen-check
gen-check: gen ## Fail if generated code is out of date
	@test -z "$$(git status --porcelain -- $(GENERATED))" || \
		{ echo "generated code is out of date, run make gen and commit:"; git status --porcelain -- $(GENERATED); exit 1; }

.PHONY: migrate
migrate: ## Apply migrations to DATABASE_URL
	cd api && $(GOOSE) -dir $(MIGRATIONS) postgres "$$DATABASE_URL" up

.PHONY: migrate-down
migrate-down: ## Roll back the last migration on DATABASE_URL
	cd api && $(GOOSE) -dir $(MIGRATIONS) postgres "$$DATABASE_URL" down

.PHONY: migrate-status
migrate-status: ## Show migration status for DATABASE_URL
	cd api && $(GOOSE) -dir $(MIGRATIONS) postgres "$$DATABASE_URL" status

.PHONY: migrate-check
migrate-check: ## Check migration files parse, without a database
	cd api && $(GOOSE) -dir $(MIGRATIONS) validate

.PHONY: test
test: ## Run Go and web unit tests
	cd api && go test $(GOTESTFLAGS) ./...
	cd web && npm test

# On Windows, testcontainers sometimes fails to find Docker when two test
# packages start at once. Naming the endpoint skips that search. A DOCKER_HOST
# that is already set wins, and other systems are left alone.
ifeq ($(OS),Windows_NT)
TEST_DOCKER_HOST := DOCKER_HOST="$${DOCKER_HOST:-$$(docker context inspect --format '{{.Endpoints.docker.Host}}')}"
endif

# -count=1 because Go caches results without noticing a changed migration.
.PHONY: test-integration
test-integration: ## Run Go tests that start Postgres in Docker
	cd api && $(TEST_DOCKER_HOST) GOOSE_VERSION=$(GOOSE_VERSION) go test $(GOTESTFLAGS) -count=1 -tags=integration -run Postgres ./...

.PHONY: shots
shots: ## Save screenshots of the web pages at three widths to web/.shots
	cd web && npx playwright install --only-shell chromium
	cd web && npm run shots

# The production build with a database in memory, on http://localhost:8088.
E2E_STACK        := docker compose -f docker-compose.e2e.yml
E2E_DATABASE_URL := postgres://corong:corong@localhost:15433/corong?sslmode=disable

.PHONY: e2e
e2e: ## Run the browser tests against the production build, in a stack of their own
	cd web && npx playwright install --only-shell chromium
	$(MAKE) e2e-up
	cd web && npm run e2e; status=$$?; cd ..; \
	  test $$status -eq 0 || $(E2E_STACK) logs --no-color > web/test-results/containers.log; \
	  $(E2E_STACK) down; exit $$status

.PHONY: e2e-up
e2e-up: ## Build and start the stack of the browser tests, and leave it running
	$(E2E_STACK) up --detach --wait db
	$(MAKE) migrate DATABASE_URL='$(E2E_DATABASE_URL)'
	$(E2E_STACK) up --build --detach --wait

# Takes about ten minutes. Not in CI: a shared machine gives a different score every time.
.PHONY: lighthouse
lighthouse: ## Measure the reports of a production build, see docs/performance.md
	cd web && npx playwright install --only-shell chromium
	cd web && LIGHTHOUSE_VERSION=$(LIGHTHOUSE_VERSION) node e2e/lighthouse.ts $(PAGES)

# Needs an API with a million leads in the network corong-loadtest, see
# docs/performance.md. Fails if a report is slower than its target. Not in CI, for the
# same reason. DURATION=30s VUS=3 make loadtest is a quick try.
.PHONY: loadtest
loadtest: ## Read reports and leads as several people at once, see docs/performance.md
	MSYS_NO_PATHCONV=1 docker run --rm --network corong-loadtest -v "$(CURDIR)/loadtest:/loadtest:ro" \
	  -e DURATION -e VUS -e BASE_URL -e EMAIL -e PASSWORD \
	  grafana/k6:$(K6_VERSION) run --quiet --no-usage-report /loadtest/reports.js

.PHONY: lint
lint: lint-api lint-web ## Lint and typecheck both sides, check formatting

.PHONY: lint-api
lint-api: ## Lint Go code and check formatting
	cd api && $(GOLANGCI_LINT) run ./...
	cd api && $(GOLANGCI_LINT) fmt --diff ./...

.PHONY: lint-web
lint-web: ## Lint and typecheck web code, check formatting
	cd web && npm run lint
	cd web && npm run typecheck
	cd web && npm run format:check

.PHONY: vuln
vuln: ## Check Go and npm dependencies for known vulnerabilities
	cd api && $(GOVULNCHECK) ./...
	cd web && npm audit --omit=dev

.PHONY: secrets
secrets: ## Scan the git history for leaked secrets
	$(GITLEAKS) git --redact --no-banner .

.PHONY: fmt
fmt: ## Format Go and web code
	cd api && $(GOLANGCI_LINT) fmt ./...
	cd web && npm run format

.PHONY: build
build: ## Build the API binary and the web bundle
	cd api && go build -o bin/api$$(go env GOEXE) ./cmd/api
	cd web && npm run build

.PHONY: check-history
check-history: ## Fail if any commit or tracked file mentions an assistant or tool
	@if git log --all --format='%an <%ae>%n%cn <%ce>%n%B' | grep -iE '$(HISTORY_PATTERN)'; then \
		echo "history check failed"; exit 1; fi
	@if git grep -iE '$(TREE_PATTERN)' -- . ':!*.gen.go' ':!*.gen.ts' ':!api/internal/repo/queries'; then \
		echo "tree check failed"; exit 1; fi
	@echo "history and tree are clean"
