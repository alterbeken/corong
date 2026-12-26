# Contributing

I work on this alone and in my free time. Reports of bugs are welcome, and so are small fixes.
Before anything larger please open an issue, so that nobody writes something I cannot take.
Security problems go another way, see [SECURITY.md](SECURITY.md).

## Setting up

[README.md](README.md#running-it) has the requirements. After `make install` and `make demo` you
have the app with data. The dev server reloads by itself.

## Before a pull request

```sh
make lint
make test
make test-integration   # needs Docker
make gen-check          # after a change to openapi.yaml or a query
make e2e                # needs Docker, after a change to a page or to the server
```

CI runs the same. On Windows use Git Bash.

- A change of the API starts in `api/openapi.yaml`, then `make gen`.
- A new operation needs a case in `isolation_integration_test.go`. The test fails until it has
  one.
- A migration has a way back, and the version before it must still run on its result.
- Every query on the data of an organization filters on `org_id`.
- A new number in a report needs a test with numbers that can be checked by hand, and a line in
  [docs/analytics.md](docs/analytics.md).
- Texts of the web app are in Indonesian, in `web/src/lib/i18n.ts`. Everything else is in English.
- Look at a changed page with `make shots` at all three widths, and use it once without a mouse.
- A new dependency needs a reason in the pull request.

Commits follow [Conventional Commits](https://www.conventionalcommits.org), such as
`feat(leads): export the list as CSV`. The body says why, if that is not obvious.
