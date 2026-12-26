# Putting the demo online

This describes a free public demo: anyone can look around with a read-only account, and
nobody can register. It takes three services, because no single free one does all of it:

| Part | Service | What it does |
| --- | --- | --- |
| Web pages | Cloudflare Workers | Serves the files and passes `/api` on to the API, so the browser only sees one address |
| API | Render | Runs `api/Dockerfile` |
| Database | Neon | Postgres 18 |

Why these three is in [adr/007-free-demo.md](adr/007-free-demo.md). I checked plans, limits
and menu names in their documentation on 26 December 2026. They change, so a button may be
called something else by now. What I ran myself is the same setup on a laptop: the Worker
in front of the API image with a tenth of a processor and 512 MB.

## What you need

- An account at [Neon](https://neon.com), [Render](https://render.com) and
  [Cloudflare](https://dash.cloudflare.com/sign-up). Signing in with GitHub is the easiest
  for the first two. None of them asks for a card for the free plan, according to their
  documentation. If Render asks for one anyway, see
  [when something goes wrong](#when-something-goes-wrong). Without a card nothing can cost
  money: a service that reaches its limit stops until the next month.
- The repository on GitHub, with this version on `main`.
- Go, make and Git Bash on your computer, as for [running it locally](../README.md#running-it).
  Docker is not needed here.

Set aside about an hour for the first time.

## 1. Make the secrets

Run this twice in Git Bash and keep both lines for the next steps:

```sh
openssl rand -base64 32
```

| Name | What it is for | Where it goes |
| --- | --- | --- |
| `DATA_SECRET` | Hashes phone numbers and signs for API keys. It can never change | Render and `deploy.local` |
| `PROXY_SECRET` | Proves to the API that a request came through Cloudflare | Render and Cloudflare, the same value |

Then two passwords:

| Name | Who knows it | How to make it |
| --- | --- | --- |
| `SEED_PASSWORD` | Only you. It opens the owner accounts, which can change and delete things. Their email addresses are public | `openssl rand -base64 24`. Do not think of one yourself: nothing stops someone with many addresses from guessing for weeks |
| `SEED_VIEWER_PASSWORD` | Everyone. It ends up in the web page, for the "Coba demo" button | Any words, at least 10 characters |

They must differ, and the seed refuses to run if they do not. Keep the first three in a
password manager. Never put any of them in a file that git knows, in an issue or in a pull
request.

## 2. Database at Neon

1. Create a project: name `corong`, Postgres **18**, region **AWS Asia Pacific
   (Singapore)**, which is also where the API will be.
2. Open **Connect** on the dashboard. Turn **Connection pooling** off and copy the
   connection string. The host must not contain `-pooler`: the API changes settings of its
   connections, which the pooler does not allow.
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

   The first one ends with `successfully migrated database to version: 9`, or a higher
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
   | `VITE_EXPORT_MAX_ROWS` | `5000`, the same as `EXPORT_MAX_ROWS` in `render.yaml` |

   The last one is the number of rows that the list of leads names next to **Unduh CSV**.
   The API does not tell the page its limit, so the two have to be the same. If this one is
   higher, people start downloads that are refused, and every refusal uses up one of the
   two they have per minute. Whoever changes `EXPORT_MAX_ROWS` changes this one too and
   builds the pages again. Without it, or if it is not a plain number, no limit is named.

4. Deploy, and write down the address: `https://corong.<your subdomain>.workers.dev`. The
   sign-in page opens, but signing in fails for now, because the Worker does not know the
   API yet.
5. In the settings of the build, turn off builds for branches other than `main`. Otherwise
   every branch is built too.

## 4. API at Render

1. Choose **New > Blueprint** and the repository. Render reads `render.yaml` and asks for
   four values:

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL` | as in `deploy.local`, without the quotes |
   | `DATA_SECRET` | as in `deploy.local`, without the quotes |
   | `APP_URL` | the address from Cloudflare, without a slash at the end |
   | `PROXY_SECRET` | from step 1 |

   `JWT_SECRET` is made by Render. The other settings are in `render.yaml`.
2. Wait until the service is live, and write down its address, such as
   `https://corong-api-ab12.onrender.com`.

## 5. Connect the two

In the Worker, under **Settings > Variables and Secrets**, add two of the type **Secret**:

| Name | Value |
| --- | --- |
| `API_ORIGIN` | the address of the API from Render, without a slash at the end |
| `PROXY_SECRET` | the same as at Render |

Save and deploy. They stay when a new version is deployed.

## 6. Check it

With your own addresses instead of these:

```sh
WEB=https://corong.example.workers.dev
API=https://corong-api-ab12.onrender.com

curl -i $API/healthz                  # 200. The first time can take a minute
curl -i $API/api/v1/me                # 403: only the web app may use the API
curl -i $WEB/api/v1/me                # 401 and an X-Request-Id: the API answered
curl -sI $WEB/masuk | grep -i content-security-policy
```

Then in a private browser window:

- **Coba demo** opens the overview of Renovasi Rapi for the last 90 days. The figures are
  not empty, and there is at least one sentence below **Selisih yang menonjol**.
- Below **Prospek**, the text next to **Unduh CSV** names 5.000 rows. Without a filter the
  download is refused, with the dates of one month it works.
- There is no link to register, and `/daftar` says that registration is closed.
- Below **Sumber dan mitra** there is no button to add anything.
- Signing in as `pemilik@renovasi.example` works with `SEED_PASSWORD` and fails with
  `SEED_VIEWER_PASSWORD`.
- After 15 minutes without visitors the sign-in page says that the server is waking up,
  and goes on by itself after about a minute.

## After that

### A new version

Merging into `main` is enough. Render waits for the checks on GitHub, Cloudflare does not.
Both need no secret at GitHub: they were given access to the repository instead.

So for some minutes the new pages talk to the old API. It ignores fields it does not know, and
what someone typed into a new one is lost without an error. If a version adds fields to a form,
merge when nobody is working, and check that Render is done before entering anything.

If the new version has a migration, run it **before** merging, from the branch:

```sh
make deployed-migrate
```

The version that is still running has to work with the new tables, so a migration may add
things, and only a later one may remove what no version uses anymore. If you forget it, the
new API does not start, says `run make migrate first` in its log, and Render keeps the old
one running. Run the migration then and choose **Manual Deploy** at Render.

### Going back

- **API:** choose an earlier deploy at Render and **Rollback**. That also turns off
  automatic deploys. Turn them on again in the settings once `main` is fixed.
- **Web:** choose an earlier version under **Deployments** of the Worker and roll back.
  The next merge replaces it.
- **Database:** an older API runs on newer tables, so this is rarely needed.
  `make deployed-migrate-down` undoes the last migration, together with the data it added.
  Go back to the older API first. For data that was lost, Neon can restore the state of up
  to 6 hours ago.

### Fresh demo data

The history ends on the day it was made. After a month the last 30 days are empty, so run
this every few weeks:

```sh
make deployed-seed SEEDFLAGS=-replace
```

It deletes the two demo organizations with everything in them and makes them again, in one
transaction. Visitors can use the old data until the new one is complete, and then have to
sign in again. Other organizations are not touched. If someone else owns an organization with
the same name in the address, nothing changes at all.

### A different password

For the demo account: change `SEED_VIEWER_PASSWORD` in `deploy.local`, run the command
above, change `VITE_DEMO_PASSWORD` at Cloudflare and build again. For the owner accounts the
first two steps are enough, with `SEED_PASSWORD`. `PROXY_SECRET` has to change at Render and
Cloudflare. In between, the demo does not answer.

## What the free plans allow

| Limit | Enough for |
| --- | --- |
| Neon: 1 GB of data | The demo data takes 100 MB. After renewing it three times it was 237 MB, because Postgres keeps the freed space for the next time |
| Neon: 100 hours of a full processor a month | 400 hours at the smallest size. It sleeps after 5 minutes without queries |
| Neon: 5 GB sent to the API a month | Normal use. A visitor could use it up on purpose, by loading lists and files all day. `render.yaml` has lower limits than usual to make that slow. The database then stops until the next month |
| Render: 750 hours a month | One service that never sleeps |
| Render: 5 GB of traffic a month | Reports are a few kilobytes each |
| Cloudflare: 100,000 requests a day to the Worker | Requests for the API and for pages other than the first. Files do not count. Someone with a script can use them up, and the demo is back the next day |

Do not let a monitor ping the API to keep it awake. If it asks for more than `/healthz`, it
keeps the database awake too, and 400 hours are not a whole month.

## When something goes wrong

| What you see | What it is |
| --- | --- |
| Render asks for a card | Its documentation says the free plan needs none, but some people report it for blueprints. Create the service by hand instead: **New > Web Service**, Docker, plan Free, region Singapore, Dockerfile path `./api/Dockerfile`, build context `./api`, health check `/healthz`, and the variables from `render.yaml`. For `JWT_SECRET` run `openssl rand -base64 32` once more |
| `invalid configuration` in the log of Render | The lines below it name each variable and what is wrong with it |
| `the database is at migration ...` | `make deployed-migrate` was not run |
| Every request on the web address is a 403 with "The API only answers through its web address" | `PROXY_SECRET` differs between Render and Cloudflare |
| 500 with "API_ORIGIN and PROXY_SECRET are not set" | Step 5 is missing |
| "Server belum menjawab" for longer than two minutes | Look at the log at Render. The service may be suspended because a limit is used up |
| "Akun demo sedang tidak bisa dipakai" | `VITE_DEMO_PASSWORD` is not the password the seed used, or the seed never ran |
| `password authentication failed` from make | The connection string in `deploy.local` lost a character, or its quotes |

## Sources

[Neon plans](https://neon.com/docs/introduction/plans),
[Render free](https://render.com/docs/free),
[Render blueprints](https://render.com/docs/blueprint-spec),
[Render rollbacks](https://render.com/docs/rollbacks),
[Cloudflare static assets](https://developers.cloudflare.com/workers/static-assets/),
[Cloudflare builds](https://developers.cloudflare.com/workers/ci-cd/builds/),
[Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/).
