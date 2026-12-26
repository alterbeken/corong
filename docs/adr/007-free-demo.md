# 007. A free public demo

Status: accepted, December 2026. The API moved to Vercel in the same month, and this page
describes it there.

## Context

I want people to try Corong without installing it, and I do not want to pay for that or
watch over it. Strangers may not register, because nobody has to confirm an email address
yet. The refresh cookie only works if the pages and the API have the same address
([001](001-stack-and-layout.md)).

## Decisions

**Three free services.** Cloudflare Workers has the pages, Vercel runs the API from
`api/Dockerfile`, Neon has the database. The pages do not sleep, so while the API starts the
visitor sees a page that says so. [deploy.md](../deploy.md) has the steps and the limits.

**A Worker passes `/api` on, about 80 lines in `web/worker/proxy.ts`.** Cloudflare Pages
can redirect to another host but not forward to it, so some code is needed either way. The
Worker only runs for addresses that are no file, which keeps files out of its daily limit.

**The Worker and the API share a secret.** The address of the API at Vercel is public. By
the address of the sender the API cannot tell the Worker from anyone else, so
`X-Forwarded-For` proves nothing there. With `PROXY_SECRET` set, the API refuses every
request that does not bring it, except `/healthz`. The Worker names the visitor, from a
header that Cloudflare sets itself, and removes what the visitor sent under these names.
`TestGateway`, `TestOnlyTheProxyGetsIn` and `web/worker/proxy.test.ts` try to get around it.

**Everyone shares one read-only account.** The button on the sign-in page has its password.
The two things that follow from that:

- The accounts that can change something have another password. `cmd/seed` refuses to run
  outside dev if the two are the same, or if the first one is the password of the local demo.
- Nothing one visitor does may be felt by the next. `TestPostgresNobodyCanSpoilASharedViewer`
  calls every operation in `openapi.yaml` as that account and compares the rows of the
  organization before and after. It also led to counting requests per user **and** address,
  see [004](004-limits-and-headers.md). Before, one visitor could have used up the requests
  of all.

**Registration has a switch, and mail is optional while it is off.** The demo has no
mail server, and nobody can register or be invited there. An invite then gets a 409 that says so, before anything is
stored. The pages know from a variable at build time that registration is closed, so they
can say it while the API sleeps.

**The API does not start on tables that are too old.** Nothing runs the migrations on a
deploy, so I run them from my computer before merging. If I forget, the new version stops with
a message instead of giving wrong numbers. The demo is down until I do.

**The pages explain the wait.** After four seconds without an answer the sign-in page shows
up anyway, says that the server is waking up, and goes on by itself. A host may answer with a
page of its own meanwhile. The Worker recognizes it by the missing `X-Request-Id` and turns
it into a 502 with `Retry-After`, which the web app repeats. Only the first refresh and the
sign-in are repeated, other requests fail as before.

**I renew the data by hand.** `cmd/seed -replace` makes the two organizations again, so that
the last 30 days are not empty. A scheduled job would need the database password at GitHub.

## Consequences

- The first visitor after some quiet minutes waits until the API has started.
- Vercel can run several instances. The limits per minute are then counted by each one, see
  [004](004-limits-and-headers.md).
- Someone who wants to can use up the traffic of the database, by loading lists and files all
  day, and the demo is gone until the next month. The limits per address make it slow, not
  impossible. A budget per day for the whole organization would stop it.
- The daily requests of the Worker can be used up without an account, since refused ones count
  too. Stopping that takes a domain of my own with a rule at Cloudflare.
- At most two downloads run at the same time for one organization, so a third visitor gets a
  503 and has to try again.
- Sessions of visitors and their entries in the audit log stay until the data is renewed.
- Vercel and Cloudflare both deploy on a merge. They do not wait for the checks at GitHub or
  for each other. A pull request has to be green before I merge it, and for some minutes one
  side is older than the other.
- Browsers that do not send `Sec-Fetch-Site`, older than about 2023, cannot sign in here.
  The API sees another host name than they do and takes them for a page of another site.
- The Worker can read every request, passwords included. So can anyone who gets into my
  account at Cloudflare.
