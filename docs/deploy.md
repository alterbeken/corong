# Putting the demo online

This describes a free public demo: anyone can look around with a read-only account, and
nobody can register. It takes three services, because no single free one does all of it:

| Part | Service | What it does |
| --- | --- | --- |
| Web pages | Cloudflare Workers | Serves the files and passes `/api` on to the API, so the browser only sees one address |
| API | Vercel | Builds `api/Dockerfile` and runs it as a container |
| Database | Neon | Postgres 18 |

Why these three is in [adr/007-free-demo.md](adr/007-free-demo.md). I checked plans, limits
and menu names in their documentation on 26 December 2026. They change, so a button may be
called something else by now. What I ran myself is the same setup on a laptop: the Worker
in front of the API image.

## What you need

- An account at [Neon](https://neon.com), [Vercel](https://vercel.com/signup) (plan Hobby, which
  is for personal and non-commercial use) and
  [Cloudflare](https://dash.cloudflare.com/sign-up). Signing in with GitHub is the easiest
  for the first two. Without a card nothing can cost money: a service that reaches its limit
  stops until the next month.
- The repository on GitHub, with this version on `main`.
- Go, make and Git Bash on your computer, as for [running it locally](../README.md#running-it).
  Docker is not needed here.

Set aside about an hour for the first time.

## 1. Make the secrets

Run this three times in Git Bash and keep the lines for the next steps:

```sh
openssl rand -base64 32
```

| Name | What it is for | Where it goes |
| --- | --- | --- |
| `DATA_SECRET` | Hashes phone numbers and signs for API keys. It can never change | Vercel and `deploy.local` |
| `PROXY_SECRET` | Proves to the API that a request came through Cloudflare | Vercel and Cloudflare, the same value |
| `JWT_SECRET` | Signs the access tokens, which last 15 minutes. A new one signs nobody out: sessions are rows in the database | Vercel |

Then two passwords:

| Name | Who knows it | How to make it |
| --- | --- | --- |
| `SEED_PASSWORD` | Only you. It opens the owner accounts, which can change and delete things. Their email addresses are public | `openssl rand -base64 24`. Do not think of one yourself: nothing stops someone with many addresses from guessing for weeks |
| `SEED_VIEWER_PASSWORD` | Everyone. It ends up in the web page, for the "Coba demo" button | Any words, at least 10 characters |

They must differ, and the seed refuses to run if they do not. Keep all of them except
`SEED_VIEWER_PASSWORD` in a password manager. Never put any of them in a file that git knows, in an issue or in a pull
request.

## 2. Database at Neon

1. Create a project: name `corong`, Postgres **18**, region **AWS Asia Pacific
   (Singapore)**, which is also where the API will be.
2. Open **Connect** on the dashboard. Turn **Connection pooling** off and copy the
   connection string. The host must not contain `-pooler`: the API changes settings of its
   connections, which the pooler does not allow. It has to end with
   `?sslmode=require&channel_binding=require`. Add the second part if it is missing: without it
   nobody notices when another server poses as the database.
3. In the folder of the repository, make a file called `deploy.local`. Git ignores it, like
   everything that ends in `.local`. Keep the quotes:

   ```sh
   DATABASE_URL='postgresql://...'
   DATA_SECRET='...'
   SEED_PASSWORD='...'
   SEED_VIEWER_PASSWORD='...'
   ```

4. Make the tables, then the demo data:

   ```sh
   make deployed-migrate
   make deployed-seed
   ```

   The first one ends with `successfully migrated database to version: 10`, or a higher
   number. The second one lists four accounts. It adds 50,000 leads, which took 18 seconds
   with a database on the same computer and takes longer over the internet.

## 3. Web pages at Cloudflare

1. Under **Workers & Pages**, create an application and import the repository from GitHub.
   Give Cloudflare access to this repository only.
2. Fill in:

   | Field | Value |
   | --- | --- |
   | Name | `corong`, the same as in `web/wrangler.jsonc` |
   | Production branch | `main` |
   | Root directory | `web` |
   | Build command | `npm run build` |
   | Deploy command | `npx wrangler@4.177.0 deploy` |

3. Add these **build** variables. They become part of the pages, so none of them is secret:

   | Name | Value |
   | --- | --- |
   | `VITE_REGISTRATION` | `closed` |
   | `VITE_DEMO_EMAIL` | `akuntan@renovasi.example` |
   | `VITE_DEMO_PASSWORD` | the value of `SEED_VIEWER_PASSWORD` |
   | `VITE_EXPORT_MAX_ROWS` | `5000`, the same as `EXPORT_MAX_ROWS` at Vercel |

   The last one is the number of rows that the page names after **Unduh CSV** was refused
   because the file would be too large. The API does not tell the page its limit, so the two
   have to be the same. Whoever changes `EXPORT_MAX_ROWS` changes this one too and builds the
   pages again. Without it, or if it is not a plain number, no limit is named.

4. Deploy, and write down the address: `https://corong.<your subdomain>.workers.dev`. The
   sign-in page opens, but signing in fails for now, because the Worker does not know the
   API yet.
5. In the settings of the build, turn off builds for branches other than `main`. Otherwise
   every branch is built too.

## 4. API at Vercel

1. Add a new project and import the repository from GitHub. Before the first deploy, fill in:

   | Field | Value |
   | --- | --- |
   | Root Directory | `api` |
   | Framework Preset | **Container** |

2. Add these environment variables for **Production**:

   | Name | Value |
   | --- | --- |
   | `APP_ENV` | `prod` |
   | `HTTP_ADDR` | `:10000`, where the API listens |
   | `PORT` | `10000`, where Vercel sends the requests. The two have to agree, without it Vercel uses 80 |
   | `REGISTRATION` | `closed` |
   | `EXPORT_MAX_ROWS` | `5000`, the same as `VITE_EXPORT_MAX_ROWS` at Cloudflare |
   | `RATE_LIMIT_EXPORT` | `2` |
   | `RATE_LIMIT_USER` | `120` |
   | `DATABASE_URL` | as in `deploy.local`, without the quotes |
   | `DATA_SECRET` | as in `deploy.local`, without the quotes |
   | `JWT_SECRET` | from step 1 |
   | `PROXY_SECRET` | from step 1 |
   | `APP_URL` | the address from Cloudflare, without a slash at the end |

   The three limits are lower than usual, because the free database may only send 5 GB a month.
3. In the settings for functions, set the region to **Singapore (sin1)**, next to the
   database. In another region every query travels there and back.
4. Deploy. A change to a variable or to the region only counts from the next deploy on.
5. Write down the **production** address of the project, such as
   `https://corong-api.vercel.app`. The addresses of single deployments are longer and ask
   for a Vercel account, so the Worker cannot use them.

There is no file with these settings in the repository. This table is the only list of them, so
change it together with the dashboard.

## 5. Connect the two

In the Worker, under **Settings > Variables and Secrets**, add two of the type **Secret**:

| Name | Value |
| --- | --- |
| `API_ORIGIN` | the production address of the API at Vercel, without a slash at the end |
| `PROXY_SECRET` | the same as at Vercel |

Save and deploy. They stay when a new version is deployed.

## 6. Check it

With your own addresses instead of these:

```sh
WEB=https://corong.example.workers.dev
API=https://corong-api.vercel.app

curl -i $API/healthz                  # 200. The first time takes a little longer
curl -i $API/api/v1/me                # 403: only the web app may use the API
curl -i $WEB/api/v1/me                # 401 and an X-Request-Id: the API answered
curl -sI $WEB/masuk | grep -i content-security-policy
```

Then in a private browser window:

- **Coba demo** opens the overview of Renovasi Rapi for the newest quarter that ended more than
  30 days ago. The figures are not empty, and there is at least one link below
  **Yang menonjol**.
- Below **Prospek**, **Unduh CSV** is refused with **Semua waktu**, because the file would have
  more than 5,000 rows. With the dates of one month it works.
- There is no link to register, and `/daftar` says that registration is closed.
- `/pengaturan/sumber` has no button to add anything.
- Signing in as `pemilik@renovasi.example` works with `SEED_PASSWORD` and fails with
  `SEED_VIEWER_PASSWORD`.
- After some minutes without visitors the first answer takes longer. If it takes more than four
  seconds, the sign-in page says that the server is starting, and goes on by itself.

## After that

### A new version

Merging into `main` is enough. Vercel builds the API and Cloudflare the pages, both by themselves,
because they were given access to the repository. Neither needs a secret at GitHub. Only
[renewing the demo](#fresh-demo-data) does.

**They do not wait for each other, and neither waits for the checks on GitHub.** So merge only
when the checks are green, and expect some minutes in which one side is new and the other old:

- New pages with the old API: it ignores fields it does not know, and what someone typed into a
  new one is lost without an error. A number that only the new API sends is missing.
- The new API with old pages: they may lack a field that the API now insists on, and the form is
  refused. A page that was open before the merge stays old until it is loaded again.

If a version changes a form or a report, merge when nobody is working, and check that **both**
are done before entering anything: the newest production deployment at Vercel is **Ready**, and
the newest version is active below **Deployments** of the Worker.

If the new version has a migration, run it **before** merging, from the branch:

```sh
make deployed-migrate
```

The version that is still running has to work with the new tables, so a migration may add
things, and only a later one may remove what no version uses anymore. If you forget it, the
new API does not start and says `run make migrate first` in its log. The image was built without
an error, and I found nothing in the documentation of Vercel that keeps the old version in that
case, so expect the demo to be down. Run the migration then, or roll back.

Migration 10 (notes, follow-up days and lost reasons) only adds: a table, three columns and four
indexes. The version before it was run on it with all of its integration tests. It locks `leads`
and `lead_events` until it is done, so pages with leads wait that long: 7 seconds with 500,000 leads
on my laptop, about one with the demo.

### Going back

- **API:** choose **Instant Rollback** at Vercel. On the free plan that is only possible to the
  version right before. After it, new merges are built but do not go live. Once `main` is
  fixed, promote the newest deployment, and they do again.
- **Web:** choose an earlier version under **Deployments** of the Worker and roll back.
  The next merge replaces it.
- **Database:** an older API runs on newer tables, so this is rarely needed.
  `make deployed-migrate-down` undoes the last migration, together with the data it added.
  Go back to the older API first. For data that was lost, Neon can restore the state of up
  to 6 hours ago.

### Fresh demo data

The history ends on the day it was made. Demo data older than 30 days can miss a part of the
quarter the demo opens, and after two weeks nearly every follow-up day in it is overdue. So GitHub
makes it new every Monday at 03:23 in Jakarta, with [demo.yml](../.github/workflows/demo.yml). Until the
secrets below are there, the workflow ends green and says in a notice which ones are missing.

Set it up once, in the repository on GitHub. Environments with rules need a public repository, or a
paid plan:

1. **Settings > Environments > New environment**, with the name `demo`.
2. Below **Deployment branches and tags** choose **Selected branches and tags** and add `main`.
   This is what keeps the secrets away from pull requests: a workflow on any other branch does not get
   them, not even one that was changed to ask for them.
3. Below **Environment secrets** add these four. Do not add them as repository secrets, because every
   branch can read those.

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL` | as in `deploy.local`, without the quotes |
   | `DATA_SECRET` | as in `deploy.local`, without the quotes |
   | `SEED_PASSWORD` | as in `deploy.local`, without the quotes |
   | `SEED_VIEWER_PASSWORD` | as in `deploy.local`, and the same as `VITE_DEMO_PASSWORD` at Cloudflare. Otherwise "Coba demo" stops working after the first run |

4. **Actions > demo > Run workflow**, on `main`. It should list four accounts after a minute or
   two. Then open the demo: the newest lead is from yesterday.

The log is public if the repository is. It has no password in it, and the name of the server and of the
database user are hidden too. GitHub stops the weekly runs of a public repository after 60 days
without a commit. It sends an email then, and a button on the page of the workflow starts them again.

By hand it is the same as:

```sh
make deployed-seed SEEDFLAGS=-replace
```

It deletes the two demo organizations with everything in them and makes them again, in one
transaction. Visitors can use the old data until the new one is complete, and then have to
sign in again. Other organizations are not touched: a test compares every row of every table of another
business before and after. If someone else owns an organization with
the same name in the address, nothing changes at all.

### A different password

For the demo account: change `SEED_VIEWER_PASSWORD` in `deploy.local` and in the environment at
GitHub, run the workflow or the command above, change `VITE_DEMO_PASSWORD` at Cloudflare and build again. For the owner accounts the
first two steps are enough, with `SEED_PASSWORD`. `PROXY_SECRET` has to change at Vercel and
Cloudflare, and Vercel needs a new deploy for it. In between, the demo does not answer.

## What the free plans allow

| Limit | Enough for |
| --- | --- |
| Neon: 1 GB of data | The demo data takes 100 MB. After renewing it three times it was 237 MB, because Postgres keeps the freed space for the next time |
| Neon: 100 hours of a full processor a month | 400 hours at the smallest size. It sleeps after 5 minutes without queries |
| Neon: 5 GB sent to the API a month | Normal use. A visitor could use it up on purpose, by loading lists and files all day. The limits in step 4 are lower than usual to make that slow. The database then stops until the next month |
| Vercel: 4 hours of a busy processor a month | It counts while the API works, not while it waits for the database. Checking a password is the most expensive thing it does |
| Vercel: 360 GB-hours of memory a month | 180 hours of one instance with 2 GB. It stops after 5 minutes without requests |
| Vercel: 1,000,000 calls and 10 GB from the API a month | Reports are a few kilobytes each |
| Vercel: 4.5 MB per request | An import takes files up to 4 MB, on every server, so that the API can say what is wrong with a larger one |
| Cloudflare: 100,000 requests a day to the Worker | Requests for the API and for pages other than the first. Files do not count. Someone with a script can use them up, and the demo is back the next day |

Vercel starts more instances when many requests come at once. The limits per minute are counted
in the memory of each one, so they are looser then, see
[adr/004-limits-and-headers.md](adr/004-limits-and-headers.md).

Do not let a monitor ping the API to keep it awake: 180 hours are not a whole month. If it asks
for more than `/healthz`, it keeps the database awake too.

## When something goes wrong

| What you see | What it is |
| --- | --- |
| `invalid configuration` in the log of Vercel | The lines below it name each variable and what is wrong with it |
| Vercel says the deploy is fine, but no request is answered | `PORT` and `HTTP_ADDR` name different ports, or the API stopped at the start. The log says which |
| Vercel builds something else or finds nothing to build | Root Directory is not `api`, or Framework Preset is not **Container** |
| The first command of step 6 shows a page to sign in to Vercel | It is the address of a single deployment, or Deployment Protection covers production too |
| A script that sends a file over 4.5 MB gets a 502 instead of `too_large` | Vercel refuses it before the API sees it, and the Worker takes that for an API that is still starting. The web app does not send such a file |
| `the database is at migration ...` | `make deployed-migrate` was not run |
| Every request on the web address is a 403 with "The API only answers through its web address" | `PROXY_SECRET` differs between Vercel and Cloudflare |
| 500 with "API_ORIGIN and PROXY_SECRET are not set" | Step 5 is missing |
| "Server belum menjawab" for longer than two minutes | Look at the log at Vercel. The project may be paused because a limit is used up |
| "Akun demo sedang tidak bisa dipakai" | `VITE_DEMO_PASSWORD` is not the password the seed used, or the seed never ran |
| `password authentication failed` from make | The connection string in `deploy.local` lost a character, or its quotes |

## Sources

[Neon plans](https://neon.com/docs/introduction/plans),
[Vercel containers](https://vercel.com/docs/functions/runtimes/container),
[Vercel function limits](https://vercel.com/docs/functions/limitations),
[Vercel Hobby plan](https://vercel.com/docs/plans/hobby),
[Vercel rollbacks](https://vercel.com/docs/instant-rollback),
[Vercel deployment protection](https://vercel.com/docs/deployment-protection),
[Cloudflare static assets](https://developers.cloudflare.com/workers/static-assets/),
[Cloudflare builds](https://developers.cloudflare.com/workers/ci-cd/builds/),
[Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/).
