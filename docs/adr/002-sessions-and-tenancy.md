# 002. Sessions, tokens and tenant isolation

Status: accepted, December 2026

## Context

Several businesses share one database, and a leak between them would be the
worst bug this product can have. People also stay signed in for weeks on office
computers and phones, so a stolen token has to stop working quickly.

## Decision

**Three lifetimes.**

| What          | Lives for                                       | Where it is kept                                        |
| ------------- | ----------------------------------------------- | ------------------------------------------------------- |
| Access token  | 15 minutes                                      | Memory of the page, sent as a bearer token              |
| Refresh token | One use, and never past the end of its session  | Cookie: `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax` |
| Session       | 30 days from the login, refreshing adds no time | Table `sessions`                                        |

The access token is a JWT signed with HS256, because the API both issues and
reads it. The refresh token is 32 random bytes, and the database only has its
SHA-256 hash. A slow hash would add nothing, since nobody can guess 256 random
bits. Passwords can be guessed, so those use argon2id with 19 MiB of memory, two
passes and one thread.

**A used refresh token ends the session.** Each refresh marks the token used and
issues a new one. If a used token comes back, two parties have a copy and I
cannot tell which one is the thief, so the session is revoked for both. Other
sessions of the same user keep working. There is no grace period: a client that
loses the response to a refresh has to sign in again. Browser tabs share the
cookie, so in the web app every call that reads or replaces it (refresh, sign-in,
registration, sign-out, accepting an invite, switching the organization) holds a
Web Lock. The tabs take turns, and each one sends
the cookie the previous one received. A tab that is closed or reloaded loses its
lock while its request is still on the way. It leaves a timestamp in
`localStorage`, and the next tab then waits up to a second for the cookie. That
makes a lost session rare, not impossible.

**A refresh also says who is signed in.** Its answer has the same profile as `GET /me`,
read in the same transaction. Every page starts with a refresh, because the access token
is only in memory, and used to ask for the profile next before it could ask for
anything else. Signing in and switching do not have it, they are rare.

**A tab notices when the session changed elsewhere.** The web app reads the
session ID from the access token. If a refresh returns a different session,
another tab signed in, maybe as someone else. The tab then drops everything it
had loaded and does not repeat the request that led to the refresh, because that
request belonged to the previous person.

**Signing in ends the session the browser had before.** The new cookie overwrites
the old one, so the old token would never be presented again. If someone had
stolen it, the reuse check could not notice. A login or registration that fails
leaves the existing session alone.

**Sessions have their own table.** The common design puts a family ID on every
refresh token and revokes by updating all rows of the family. That leaves a gap:
a rotation running at the same moment can insert a token the revocation does not
see. Here refresh and logout first lock the one session row, so they take turns.
A partial unique index also limits each session to one unused token.

**The access token carries no role.** It names the user, organization and
session. Each request looks up the role and checks that the session is still
valid. That costs one indexed query per request, and in return a logout, a role
change or a removed member takes effect at once and not up to 15 minutes later.

**Login opens the oldest membership.** One person can belong to several
organizations, and a session belongs to exactly one of them. Login takes the
membership that was created first. It is predictable, and for most people it is
their own business. The web app has a picker for the others, see
[005](005-members-and-invites.md).

**Refresh and logout need an `X-Corong-Client` header.** They are the only
endpoints that act on a cookie alone. `SameSite=Lax` already keeps the cookie off
cross-site POST requests. The header is a second check: another site can only
add it after a CORS preflight, and the API never approves this header. Every request with a
body must also be `application/json`, so an HTML form elsewhere cannot sign
someone in to an account that is not theirs. I did not add a double-submit
token, because it would protect the same two endpoints from the same attack.

**Endpoints are closed by default.** The API reads the list of public operations
from `openapi.yaml` and asks for an access token everywhere else.

**Tenants are separated by an `org_id` filter and composite foreign keys, not by
row level security.** The organization ID comes from the verified session, never
from the request, and every query on tenant data filters on it. Tables that
point at each other do so with `(org_id, id)` pairs, so Postgres itself refuses a
row in one organization that refers to a row in another; `sessions` already
points at `memberships` this way. Both are visible in the SQL I read and in
`EXPLAIN`. Row level security would also catch a query that forgets the filter,
which these two do not. But it needs a second database role that does not own
the tables, a setting on every transaction, and care that a pooled connection
never keeps the previous tenant's setting. A mistake there fails quietly too.
For now a test looks for the forgotten filter. One person who belongs to two
organizations calls every operation in `openapi.yaml` from each of them. The test
fails if a response contains anything of the other organization, or if that
organization's rows change. It only sees what an operation returns or writes for
its test data. For every ID an operation takes in its path, query or body, the
test also sends the ID of the other organization, after the same call with the
caller's own ID has worked. It reads from `openapi.yaml` which inputs are IDs, so
an operation with a new one fails until a case is added.
I plan to add row level security later as a second layer, not as a replacement.

## Consequences

- Registration answers 409 for an email that exists, so it can be used to find
  out who has an account. Hiding that needs email verification, which I left out
  for now. Login does not reveal it, neither in the answer nor by its timing.
- Four queries run before an organization is known and so do not filter on it: the
  user by email, their oldest membership, the session by token hash and the invite
  by token hash. The list of one's own organizations filters on the user only.
  `refresh_tokens` has no `org_id` of its own. A token is only reached through its
  hash or its session.
- The refresh cookie is called `__Host-corong_refresh`. When it had no prefix, a
  page on a sibling subdomain could set its own and sign a visitor in to an
  account of its choice; I tried it in Chromium and it worked. Browsers refuse the
  prefix for a cookie with a `Domain`, so it can only come from the host itself.
  `web/e2e/cookies.spec.ts` tries both names. The prefix requires `Path=/`, so the
  cookie now goes along with every request to the origin and not only with those
  to `/api/v1/auth`. The API ignores it elsewhere.
- Chromium accepts the cookie from `http://localhost`, and from names below it. I
  have not tried Firefox. Safari drops `Secure` cookies there, so local
  development in Safari needs HTTPS.
- Expired sessions stay in the table until a cleanup job exists.
