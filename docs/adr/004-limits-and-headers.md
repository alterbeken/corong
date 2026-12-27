# 004. Limits, proxies and browser headers

Status: accepted, December 2026

## Context

Before the API can be reached from the internet, guessing passwords has to become
slow, one client must not be able to use up the memory or the processor, and a
browser should refuse what the app never asks for.

## Decisions

**Requests are limited per minute, by what is known about the sender.**

| Requests                    | Counted by         | Default | Setting              |
| --------------------------- | ------------------ | ------- | -------------------- |
| Sign-in, registration and accepting an invite | IP address | 10 | `RATE_LIMIT_SIGN_IN` |
| Refresh and sign-out        | IP address         | 120     | `RATE_LIMIT_REFRESH` |
| `POST /ingest/leads`        | API key            | 60      | `RATE_LIMIT_INGEST`  |
| Sending an invite           | User, and IP address | 10    | `RATE_LIMIT_INVITE`  |
| Getting an invite           | Recipient          | 5 an hour | none               |
| Downloading leads as CSV    | User at one IP address | 5   | `RATE_LIMIT_EXPORT`  |
| Everything else in `/api/v1`| User at one IP address | 300 | `RATE_LIMIT_USER`    |

Each of them has a bucket that starts full and fills up again evenly, so after a
quiet minute the whole number is available at once, and up to twice as many fit
into the first minute. Beyond it the answer is a 429 with `Retry-After`, and the
web app says how many seconds are left. Refreshing has a looser limit because
every loaded page needs one, a whole office can share an address, and nobody can
guess a refresh token. The count comes before the body is looked at. A new public
operation gets the strict limit unless the code says otherwise. An IPv6 address
counts as its /64, because a single customer can use all of one.

**A user has one count for each address.** At first there was one for all sessions
together. Then I made a demo where everyone signs in with the same account, and a
single visitor could have used up the requests of the others. The price is that
someone with many addresses gets the limit many times. Invites are still counted for
the user alone, because each one is an email to somebody.

**Pages of other sites are refused before anything is counted.** Browsers let
every page send an empty `POST` without asking first, and ten of them would have
used up the sign-ins of the visitor's address. Now they get a 403, by
`Sec-Fetch-Site` or the `Origin` header. Clients that are not browsers send
neither and are not affected.

**The buckets are in the memory of the process.** That needs no other service,
and one instance is enough for the load. The price:

- With several instances each one counts by itself, so the limits multiply by
  their number. The demo at Vercel accepts that, because the host starts more of them only when
  many requests come at once. Where a limit has to hold exactly, the counts have to move to
  something the instances share.
- A restart fills every bucket.
- At most 100,000 addresses, users or keys are remembered per limit. Beyond that a
  random one is forgotten and starts again. The other choice was to refuse new
  ones, which would let someone with many addresses lock everybody out.

**`X-Forwarded-For` only counts when a known proxy sends it.** `TRUSTED_PROXIES`
lists them, and by default there are none. The API reads the header from its end
and stops at the first address that is not a trusted proxy, because whatever
comes before that was sent by the client. Caddy replaces the header with the one
address it believes in. If a load balancer stands in front of Caddy, its
addresses go into `CADDY_TRUSTED_PROXIES`. A deployment that forgets one
of these settings is safe but strict: all visitors share one limit. The API writes
a warning, once, if `TRUSTED_PROXIES` is what is missing. It cannot tell when
`CADDY_TRUSTED_PROXIES` is.

**Where everyone can reach the API directly, a shared secret replaces the list.** The
address of the sender proves nothing then. With `PROXY_SECRET` set the API refuses
everything but `/healthz` unless the proxy sends the secret, and takes the client from
a header of that proxy. [007](007-free-demo.md) has the reasons. It cannot be combined
with `TRUSTED_PROXIES`, so there is always one answer to who may name the client.

**At most four passwords are hashed at a time** (`PASSWORD_HASHES`). Each hash
takes 19 MiB and a processor core. A limit per address does not help against
many addresses, this does. A sign-in waits up to 5 seconds for its turn and then
gets a 503 with `Retry-After`.

**Uploads and imports have places.** Eight files may be on their way
(`IMPORT_MAX_UPLOADS`), because each can take up 4 MB of memory, and two imports
may run (`IMPORT_MAX_RUNNING`). One organization gets at most half of the places
for uploads, since a slow upload can hold one for 30 seconds. Whenever a browser
is refused, with a 401, a 429 or this 503, the rest of its body is read and thrown
away first: browsers report a lost connection if the answer comes while they are
still sending. An import that takes
longer than `IMPORT_TIMEOUT` gets a 422 with `took_too_long`, not a 503, because
the same file would most likely take as long again.

**Only ingestion and imports take large bodies.** Everywhere else 64 KiB is the
limit, or one user could make the API hold several hundred megabytes with
requests that never end.

**For ingestion the API key comes first, then the limit, a place, the body and
the signature.** A stranger cannot make the API read a megabyte. 32 requests may
run at once (`INGEST_MAX_RUNNING`), again at most half of them for one
organization, and one more gets a 503. An empty
`X-Corong-Signature` counts as a wrong one, so a sender whose signing broke finds
out.

**The web app has a `Content-Security-Policy` without exceptions.** Scripts,
styles, fonts, images and requests may only come from its own origin, nothing may
frame it, and inline scripts and `eval` are refused. Caddy sends it, together with
`X-Content-Type-Options` and `Referrer-Policy`, on error answers too. The browser
tests run against the production build and fail if a page breaks the policy or
comes without one. That is how I found that zod tries `new Function` for every
form; it is switched off with `jitless`.

**No other origin may use the API unless `CORS_ALLOWED_ORIGINS` names it.** The
web app does not need it. An origin on the list may send access tokens but never
cookies, so it cannot refresh or end a session.

## Consequences

- The limit for sign-ins does not see one account being tried from many
  addresses. Locking the account would let anyone lock out its owner. The 10
  character minimum and the list of common passwords have to hold there.
- If the time of an import runs out in the very moment it is being committed, the
  answer says that nothing was saved although it may have been. Sending the same
  file again then gives a 409 that says how many leads of it there are.
- An upload has 30 seconds. Above that it gets the same `took_too_long`, but the
  browser may show a lost connection instead, since it is still sending.
- An organization can have 20 active API keys and each has a limit of its own, so
  1,200 requests a minute. The places are what bounds the load then.
- Providers give some customers a /56 or /48, which is hundreds or thousands of
  /64. Such a customer gets that many times the sign-ins. The limit for hashing
  holds, but others may see the 503 meanwhile.
- Requests with a wrong API key or an invalid access token are not counted. They
  cost at most one indexed query.
- Everyone behind one address shares its limit. An office where more than ten
  people sign in within the same minute sees the 429 and has to wait a few seconds.
- Two organizations together can still fill all places for uploads, and one can
  fill both places for imports.
- Caddy does not send `Strict-Transport-Security`. It belongs to whatever has the
  certificate. At Cloudflare the files and the Worker send it.
- The same headers are written down twice, in `web/Caddyfile` and in
  `web/public/_headers`. A test compares them.
- The dev server needs inline scripts, so it runs without the policy.
