# Threat model

What could go wrong with the data in Corong, what is done about it, and what is not done
yet. Written in December 2026, for a public demo in which nobody can register
([deploy.md](deploy.md)). Go tests are named by their
function, `make test` and `make test-integration` run them. Those that start with
`TestPostgres` use a real database.

## What is worth protecting

- **Leads.** Names, and phone numbers if the organization chose to store them. They
  belong to people who never agreed to anything with Corong.
- **Numbers of the business.** Revenue, win rates and which partner brings what. A
  competitor would like to know them, and wrong ones lead to wrong decisions.
- **Accounts and sessions.** Whoever has one has everything its role can see.
- **API keys.** They can add leads to an organization.
- **The secrets of the installation.** `JWT_SECRET` can make access tokens, `DATA_SECRET`
  is behind the hashes of phone numbers and the secrets of API keys.
- **The name of the mail sender.** Invites go to people who do not know Corong.

## Who could do harm

- **Anyone on the internet**, without an account, including scripts that try passwords.
- **A customer of another organization**, with a valid session of their own.
- **A member with too few rights**, or one who was just removed.
- **Someone who fills in a form.** Their name and text end up in the pages and files of
  the business.
- **Someone with a stolen device, cookie or API key.**
- **A visitor of the demo.** Its password is public, so they are signed in, as a viewer of
  made-up data.

Not covered: whoever controls the server or the database, a malicious owner of an
organization, and malware on the computer of a user.

## The eight largest risks

### 1. One organization reads or changes the data of another

This would be the worst one, because all of them share the same tables.

- The organization comes from the session and is part of every query for its data.
  Foreign keys contain it too, so a row cannot point to another organization.
- An ID of someone else is answered like one that does not exist.
- `TestPostgresTenantIsolation` goes through every operation in `api/openapi.yaml` with
  the IDs of another organization. It fails if someone adds one without a case.
  `TestPostgresSchemaRules` tries to break the rules directly in the database.
- **Not done:** row level security. A query that forgets the organization would only be
  noticed by the tests.

### 2. Someone gets into an account by guessing

- Passwords have at least 10 characters, are not on a list of common ones and are stored
  with argon2id: `TestCheckPassword`, `TestHashAndVerify`.
- 10 tries a minute per address, whatever `X-Forwarded-For` says:
  `TestPostgresSignInLimit`, `web/e2e/limits.spec.ts`. If the API has a public address of
  its own, only the proxy with the secret gets in: `TestGateway`, `TestOnlyTheProxyGetsIn`.
- Few passwords are checked at the same time, so trying them does not use up the memory:
  `TestPostgresTooManyPasswordsAtOnce`.
- The public password of the demo does not open an owner account: `TestReadPasswords`,
  `TestPostgresPasswords`.
- A wrong email and a wrong password get the same answer: `TestPostgresLogin`.
- **Not done:** a limit per account, so someone with many addresses can keep trying. A
  second factor. A way to reset a forgotten password.
- Registering says when an email already has an account. I accept that, because the
  person has to know which form to use.

### 3. Someone steals a session

- The access token is only in memory and lasts 15 minutes. The refresh token is in a
  cookie that scripts cannot read and no other subdomain can plant:
  `web/e2e/cookies.spec.ts`.
- Each refresh token works once. If a copy is used, the session ends for both:
  `TestPostgresRefreshReuseRevokesSession`, `TestPostgresRefreshConcurrentReuse`.
- Other sites cannot send requests in the name of a visitor: `TestSameSite`,
  `TestPostgresRefreshNeedsCookieAndHeader`.
- The database is asked at every request whether the session still exists, so signing out
  works at once: `TestPostgresAccessFollowsDatabase`, `TestPostgresLogout`.
- **Not done:** a list of one's sessions with a way to end them. Old sessions are not
  deleted from the database either.

### 4. Someone has more rights than they should, or keeps them too long

- The service layer checks the permission before it touches the database:
  `TestRoleMatrix`, `TestPostgresViewerChangesNothing`, `TestPostgresMemberRoles`.
- An admin cannot make themselves an owner, also not with an invite:
  `TestMayAppoint`, `TestPostgresInviteRoles`.
- Someone in the demo cannot change what the next visitor sees, or sign them out:
  `TestPostgresNobodyCanSpoilASharedViewer`.
- Removing someone or changing their role applies from the next request on:
  `TestPostgresMemberChangesApplyAtOnce`. Their open invites are revoked with it, by
  `invited_by` and not by a log: `TestPostgresInviteEndsWithTheRoleOfItsSender`.
- Who changed members, keys, invites or settings, corrected or deleted a lead, undid a move or
  exported leads is in the audit log: `TestPostgresAuditLog`, `TestPostgresMemberChangesApplyAtOnce`,
  `TestPostgresDeleteLead`, `TestPostgresExportsAreLogged`.
- **Not done:** API keys made by someone who was removed keep working. The question
  before the removal says so.

### 5. Text from a stranger runs somewhere

A lead can be called `<script>` or `=HYPERLINK(...)`.

- In the browser React writes text as text, and the Content Security Policy only allows
  files of the app: `web/e2e/headers.spec.ts`. Every other browser test fails when a page
  breaks that policy, see `web/e2e/test.ts`.
- In an exported file anything a spreadsheet would run gets an apostrophe in front:
  `TestHarmless`, `TestExportFile`, `TestPostgresExportRunsNoFormulas`. I tested the
  content of the file, not every spreadsheet program.
- Notes and the text of a lost reason cannot turn the direction of the text around them, and text that
  nobody can see is refused: `TestCleanNote`.
- A note is free text and shown as text, line breaks included, without making links of addresses:
  `web/src/features/leads/contacts.test.tsx`, `web/e2e/followUp.spec.ts`. The text of a lost reason goes
  through the same check as every other cell of an export.
- In an email a name cannot become a link: `TestNameInMailIsNoLink`.
- In the database every query has parameters. sqlc writes the code for them from
  `api/db/queries`.

### 6. Someone sends made-up leads, or the same ones again

- API keys are stored as a hash and shown once. They can add leads and nothing else:
  `TestPostgresAPIKeysStaySecret`, `TestPostgresIngestRefusals`.
- A key can demand a signature over the body and the time, which is only valid for a few
  minutes: `TestVerifySignature`, `TestPostgresIngestSignature`.
- The same request twice adds its leads once: `TestPostgresIngestReplay`,
  `TestPostgresIngestOverlappingBatches`.
- **Not done:** the signature is optional. Whoever has a key without it can add leads
  until someone revokes the key, and there is no warning when a key is suddenly used a
  lot.

### 7. Personal data gets out by a side door

- Full phone numbers are only stored if the organization turns it on, and viewers see
  them masked, in the pages, in search and in the export: `TestPostgresPhoneNumbers`,
  `TestPostgresExportMasksPhoneNumbers`.
- Logs have the route and not the address, and no names, numbers or tokens:
  `TestLoggingNeverWritesTheAddress`, `TestPostgresPhoneNumbers`,
  `TestPostgresInviteTokensStayOutOfTheLogs`, `TestPostgresExportsAreLogged`.
- What is in a note is in no log, and the audit log only says that one was deleted. Someone can
  still write a phone number into a note, and viewers would see it.
- An export has a limit of rows, a limit per minute and an entry in the audit log:
  `TestPostgresExportLimits`. It does not stop someone who may see the leads from
  taking them along in several files.
- The API does not start outside dev with the secrets or the database password of this
  repository: `TestLoadRefusesLocalSecretInProd`,
  `TestLoadRefusesLocalDatabasePasswordInProd`. CI looks for secrets in the history with
  `make secrets`.
- The workflow that renews the demo is the only one with secrets. They belong to an environment that
  only `main` may use, so a pull request cannot read them. It uses no build cache of other jobs. Its log hides
  the name of the server, but a failed connection still shows its IP address. It changes nothing of other businesses: `TestPostgresReplaceLeavesOthersAlone`.
- **Not done:** deleting an account or a whole organization, and deleting leads after some
  time. Names and stored numbers are not encrypted in the database, so its disk and its
  backups have to be.

### 8. Someone overloads the service, or uses it to send mail

- Bodies, files, rows and the number of uploads at the same time are limited:
  `TestBody`, `TestPostgresOnlyIngestTakesLargeBodies`, `TestPostgresImportLimits`,
  `TestPostgresUploadsAtOnce`. So are exported files in memory:
  `TestGuardExportPlaces`.
- Deleting all leads of an import takes one of the places imports have, and has their time limit. Or
  many who wait for the same import would hold every database connection:
  `TestPostgresDeletingImportsTakesPlacesOfImports`. A lead has at most 200 notes, because every page of
  it has all of them: `TestPostgresALeadHasAtMost200Notes`.
- Requests are limited per address, user or API key: `TestPostgresUserLimit`,
  `TestPostgresAPIKeyLimit`, `TestLimitForExports`.
- One user and one address can send 10 invites a minute, and one recipient gets 5 an
  hour at most: `TestPostgresInviteLimits`, `TestPostgresInvitesForOneAddress`.
- In the demo each address has its own count, so one visitor cannot use up the requests of
  the others: `TestLimitsOfASharedAccount`. Two slow downloads at once still hold up a third.
- **Not done, and needed before strangers can register: confirming an email address.**
  Until then `REGISTRATION=closed` keeps them out: `TestPostgresRegistrationClosed`. Where
  it is open, anyone can register with an address that is not theirs, and invite people
  from there.
- **Not done:** a limit of invites per day. Limits that several instances of the API
  share, each one counts by itself. Protection against a flood from many addresses, which
  has to come from whoever hosts it.
- Reports over a long period are slow with many leads, and a few people who open them at
  the same time slow everyone down. [performance.md](performance.md) has the numbers.

## Open points in one list

| What | When |
| --- | --- |
| Confirming an email address | Before anyone can register on the internet |
| A limit of invites per day | Before anyone can register on the internet |
| Resetting a password | Before anyone can register on the internet |
| Deleting accounts and organizations, deleting old sessions and leads | Not planned yet |
| Row level security | Not planned yet |
| A second factor, a limit per account, a list of one's sessions | Not planned yet |
| Counting limits across several instances | With the second instance |
