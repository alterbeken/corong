# How fast the reports are

Measured on 24 and 25 December 2026 with a million leads, to find out which reports get
slow and why. The target is 300 ms for p95. One request at a time stays below it for 30
days. Several people at once do not, see [below](#several-people-at-once).

## How I measured

- Data: `cmd/seed -scale=large`, 1,000,000 leads and 3.7 million events in two
  organizations. Every number here is for the larger one, Biliar 88, which got
  600,000 leads in 18 months. The seed adds the leads in random order, which is harder
  on Postgres than leads that arrive day by day.
- Postgres 18.7 from the image in `docker-compose.yml` with its default settings,
  in Docker on a Windows laptop with 8 GB of memory. The container sees 4 CPUs and
  4 GB. Tables are vacuumed first.
- One client that sends one request after the other, in the same container as the
  API and the database. The time includes checking the access token, JSON and the
  query that looks up the timezone. It does not include a network.
- Three requests of each kind are thrown away first, so the data is mostly in
  memory. The first report of the day is slower.
- I wanted 200 requests of each kind, but the slowest ones took seconds, so one round
  would have taken more than three hours, and I needed a new one after every change.
  The numbers from before the changes come from 50 requests, or 20 for the qualified
  rate and for two of the cohorts. The final ones come from 20, and the ones for a
  single step from 10. With 20 requests p95 is the second slowest one, so it only
  gives an idea.
- The laptop was in use by other programs. Differences below a fifth mean
  little, and p95 is less certain than p50.

## Result

p50 / p95 in ms over HTTP, before all changes → after them:

| Report | Period | No filter | Compared | One source | One source, compared |
| --- | --- | --- | --- | --- | --- |
| Overview | 30 days | 379 / 727 → 57 / 80 | 496 / 758 → 176 / 260 | 343 / 858 → 30 / 60 | 379 / 652 → 54 / 155 |
| Overview | 90 days | 590 / 747 → 185 / 245 | 810 / 1583 → 345 / 448 | 421 / 600 → 84 / 123 | 563 / 743 → 271 / 551 |
| Overview | 18 months | 1487 / 3759 → 942 / 1108 | 1966 / 2983 → 923 / 1109 | 1228 / 3007 → 568 / 829 | 1082 / 1984 → 567 / 640 |
| Funnel | 30 days | 529 / 1455 → 55 / 159 | 486 / 916 → 85 / 167 | 535 / 1153 → 74 / 95 | 532 / 1218 → 48 / 78 |
| Funnel | 90 days | 553 / 1292 → 126 / 188 | 568 / 1315 → 198 / 389 | 503 / 989 → 67 / 147 | 549 / 735 → 168 / 229 |
| Funnel | 18 months | 901 / 1572 → 371 / 439 | 1216 / 2276 → 443 / 636 | 897 / 2270 → 330 / 517 | 852 / 1231 → 311 / 470 |
| Time series, leads | 30 days | 507 / 1032 → 17 / 27 | 512 / 735 → 30 / 89 | 390 / 577 → 17 / 44 | 530 / 968 → 24 / 58 |
| Time series, leads | 90 days | 833 / 1380 → 42 / 79 | 921 / 1397 → 79 / 165 | 451 / 686 → 32 / 53 | 596 / 736 → 52 / 66 |
| Time series, leads | 18 months | 2215 / 7082 → 179 / 250 | 2051 / 2837 → 188 / 283 | 916 / 1401 → 135 / 227 | 908 / 1312 → 157 / 280 |
| Time series, qualified rate | 30 days | 406 / 876 → 61 / 144 | 447 / 786 → 152 / 292 | not measured → 42 / 58 | not measured → 72 / 116 |
| Time series, qualified rate | 90 days | 664 / 889 → 205 / 292 | 815 / 1169 → 380 / 524 | not measured → 97 / 149 | not measured → 189 / 311 |
| Time series, qualified rate | 18 months | 2103 / 2998 → 999 / 1157 | 1926 / 2515 → 995 / 1224 | not measured → 505 / 707 | not measured → 483 / 604 |
| Time series, median time to contact | 30 days | 60 / 90 → 17 / 22 | 121 / 213 → 28 / 31 | 31 / 37 → 14 / 17 | 55 / 81 → 25 / 35 |
| Time series, median time to contact | 90 days | 210 / 284 → 49 / 58 | 420 / 585 → 81 / 103 | 81 / 133 → 31 / 51 | 158 / 250 → 56 / 87 |
| Time series, median time to contact | 18 months | 1077 / 1178 → 188 / 292 | 1102 / 1313 → 197 / 242 | 481 / 571 → 138 / 197 | 506 / 727 → 139 / 213 |
| By source | 30 days | 47 / 89 → 25 / 29 | 89 / 144 → 66 / 119 | 26 / 39 → 14 / 24 | 41 / 63 → 27 / 65 |
| By source | 90 days | 141 / 185 → 110 / 170 | 276 / 379 → 179 / 232 | 61 / 90 → 50 / 72 | 105 / 145 → 82 / 111 |
| By source | 18 months | 649 / 766 → 630 / 866 | 648 / 752 → 708 / 1471 | 304 / 375 → 309 / 389 | 326 / 477 → 307 / 621 |
| By partner | 30 days | 48 / 122 → 26 / 42 | 95 / 155 → 66 / 90 | 26 / 39 → 15 / 20 | 45 / 102 → 35 / 45 |
| By partner | 90 days | 148 / 216 → 108 / 143 | 290 / 408 → 188 / 312 | 67 / 100 → 53 / 88 | 120 / 185 → 97 / 162 |
| By partner | 18 months | 690 / 833 → 654 / 830 | 691 / 804 → 571 / 695 | 339 / 414 → 312 / 408 | 342 / 448 → 307 / 449 |
| Response time | 30 days | 57 / 98 → 38 / 69 | 114 / 207 → 72 / 114 | 30 / 52 → 18 / 38 | 51 / 96 → 32 / 48 |
| Response time | 90 days | 174 / 297 → 114 / 185 | 364 / 491 → 202 / 291 | 72 / 109 → 58 / 89 | 153 / 222 → 145 / 213 |
| Response time | 18 months | 940 / 1125 → 728 / 815 | 907 / 997 → 738 / 818 | 464 / 687 → 378 / 456 | 462 / 642 → 394 / 493 |
| Heatmap | 30 days | 38 / 63 → 13 / 36 | 80 / 112 → 26 / 42 | 19 / 31 → 10 / 25 | 36 / 54 → 15 / 19 |
| Heatmap | 90 days | 122 / 188 → 42 / 80 | 239 / 328 → 75 / 131 | 53 / 89 → 27 / 56 | 100 / 176 → 49 / 61 |
| Heatmap | 18 months | 646 / 699 → 204 / 288 | 783 / 1162 → 198 / 258 | 338 / 1038 → 113 / 156 | 411 / 1193 → 118 / 183 |
| Cohorts | 30 days | 66 / 154 → 14 / 26 | 132 / 283 → 21 / 26 | 44 / 101 → 13 / 17 | 52 / 109 → 20 / 31 |
| Cohorts | 90 days | 149 / 475 → 30 / 46 | 328 / 695 → 58 / 70 | 65 / 102 → 28 / 40 | 114 / 175 → 47 / 53 |
| Cohorts | 18 months | 565 / 659 → 117 / 159 | 591 / 897 → 135 / 163 | not measured → 113 / 186 | not measured → 104 / 177 |

- Compared over 18 months says little: the data has almost no leads before that.
- 30 days: every median is below 180 ms and every p95 below 300 ms.
- 90 days: the medians are below 300 ms, except the overview (345 ms) and the qualified
  rate (380 ms) when they are compared with the 90 days before. p95 is also above it for
  the funnel (389 ms) and the partners (312 ms) when compared, and for the overview
  (551 ms) and the qualified rate (311 ms) of one source when compared.
- 18 months: the medians of the heatmap, the cohorts and two of the three time series are
  below 300 ms. **The overview, the funnel, the qualified rate, both breakdowns and the
  response time are not.** They take 0.3 to 1 second, and the breakdowns hardly
  gained anything.

All 112 combinations that were measured before give the same answer after, byte for
byte.

One `EXPLAIN (ANALYZE, BUFFERS)` of each query without a filter, execution time in ms,
before → after. The first queries before the changes also had to read from disk, so
their gain looks bigger than it is. TimeseriesCounts is without the qualified rate
after the changes:

| Query | 30 days | 90 days | 18 months |
| --- | --- | --- | --- |
| Overview | 4967 → 231 | 3474 → 971 | 3037 → 1885 |
| Funnel | 399 → 45 | 1043 → 191 | 2528 → 419 |
| TimeseriesCounts | 638 → 33 | 758 → 64 | 3311 → 406 |
| TimeseriesWait | 152 → 17 | 291 → 49 | 1381 → 233 |
| BreakdownBySource | 65 → 49 | 246 → 118 | 725 → 740 |
| BreakdownByPartner | 57 → 33 | 163 → 270 | 1273 → 676 |
| ResponseTime | 77 → 45 | 212 → 173 | 1134 → 891 |
| Heatmap | 48 → 26 | 260 → 56 | 1445 → 289 |
| Cohorts | 94 → 16 | 249 → 44 | 656 → 213 |

## What would make the long periods fast

The rest of the time goes into counting 600,000 leads and sorting their waiting times.
A table with the numbers per day would avoid the counting, but not for medians, which
cannot be added up. It would also have to be right again whenever a lead moves on. I
left that out: it is a decision about how the product keeps its numbers, and only an
organization with several hundred thousand leads needs it. Until then the pages open with
one quarter, about 90 days, and a long period is something people choose themselves.

I also tried more `work_mem` (16 and 32 MB instead of 4). The medians did not get
faster, and the overview failed with "No space left on device", because parallel
workers then need more shared memory than the 64 MB Docker gives a container.

What the two indexes cost when leads are added I could not tell. Adding 20,000 leads
took between 8 and 40 seconds with and without the first one, and I did not try it with
the second.

## Several people at once

Measured on 25 December 2026 with k6 2.4.0. **The target of 300 ms for p95 is missed, by
a lot.** With ten people reading, p95 of the reports is 4.8 s in one run and 8.4 s in
another. With one person it is met by no period either.

The script is `loadtest/reports.js`. Each reader signs in and then repeats this: open the
overview, wait 1 to 3 seconds, and read three pages of 50 leads with a pause after each.
The overview asks for the same six reports as the web app, all at the same moment and each
compared with the period before. The periods are 30 days, 90 days and 12 months, and half
of the time there is a filter for one source. Next to them someone signs in every five
seconds. Everything is read twice before the measurement starts.

The data is the same as above: a million leads, 600,000 of them in the organization that
is read. k6, the API and Postgres shared the 4 CPUs and 4 GB that Docker has on this
laptop, so k6 took a part of what it measured.

p50 / p95 in seconds, and how many requests that is:

| Requests | One reader, 3 minutes | Ten readers, 5 minutes | Ten readers, more shared memory |
| --- | --- | --- | --- |
| Reports, 30 days | 0.14 / 0.58 (42) | 0.98 / 3.86 (498) | 0.85 / 6.38 (396) |
| Reports, 90 days | 0.60 / 1.00 (42) | 0.94 / 4.97 (498) | 2.52 / 9.61 (402) |
| Reports, 12 months | 1.49 / 6.28 (36) | 2.15 / 5.04 (492) | 3.37 / 8.06 (390) |
| All reports | 0.55 / 3.79 (120) | 1.35 / 4.80 (1488) | 2.17 / 8.37 (1188) |
| List of leads | 0.005 / 0.017 (60) | 0.23 / 2.44 (744) | 0.42 / 5.10 (594) |
| Sign-in | 0.05 / 1.20 (39) | 1.12 / 4.14 (71) | 2.28 / 10.16 (68) |
| Failed | 0 of 292 | 7 of 2376 | 0 of 1923 |

- **Six reports at once are not six times one report.** The tables above are for one
  request after the other. Here the six share 4 CPUs, and Postgres starts several workers
  for most of them. The list of leads takes 5 ms by itself and has to wait in the same
  queue.
- **Some reports failed.** With the 64 MB of shared memory that Docker gives a container,
  7 overviews and funnels ended in a 500, "could not resize shared memory segment". Postgres
  needs that memory when workers share their results. With 256 MB nothing failed, and
  `docker-compose.yml` has that now. Any other host needs it too.
- The run with more shared memory was slower. The database had been restarted before it,
  and the laptop had been working for longer. I did not find out which of that, or
  something else, was the reason, so I would not read more into the two columns than that
  the numbers vary a lot.
- One reader is only 6 or 7 overviews per period. That is too few for a p95 worth the name.

What I would try next, and have not: fewer parallel workers per query, so that several
reports get in each other's way less, a limit of reports that run at the same time, and
the numbers per day from the section above.

To repeat it, with about 4 GB of free disk space. The database takes 1.8 GB, and adding the
leads took 36 minutes here, with other work going on:

```sh
docker network create corong-loadtest
docker run --rm -d --name corong-loadtest-db --network corong-loadtest --shm-size 256m \
  -e POSTGRES_USER=corong -e POSTGRES_PASSWORD=corong -e POSTGRES_DB=corong \
  -p 127.0.0.1:5544:5432 postgres:18.7-trixie
export DATABASE_URL='postgres://corong:corong@localhost:5544/corong?sslmode=disable'
export APP_ENV=dev JWT_SECRET=local-stack-only-local-stack-only-0000 \
  DATA_SECRET=local-stack-only-local-stack-only-1111
make migrate
(cd api && go run ./cmd/seed -scale=large)
docker exec corong-loadtest-db psql -U corong -c 'VACUUM ANALYZE'

docker build --target runtime -t corong-api-loadtest api
docker run --rm -d --name corong-loadtest-api --network corong-loadtest \
  -e DATABASE_URL='postgres://corong:corong@corong-loadtest-db:5432/corong?sslmode=disable' \
  -e HTTP_ADDR=:8080 -e APP_ENV -e JWT_SECRET -e DATA_SECRET \
  -e RATE_LIMIT_SIGN_IN=1000000 -e RATE_LIMIT_USER=1000000 corong-api-loadtest
make loadtest                      # or VUS=1 DURATION=3m make loadtest

docker stop corong-loadtest-api corong-loadtest-db
docker network rm corong-loadtest
```

## The list by who waits the longest, and by import

Measured on 27 December 2026 with 300,000 leads of one organization and `EXPLAIN (ANALYZE)`, on
the same laptop, three times each. Execution time in ms, lowest and highest, for a page of 50:

| List | ms |
| --- | --- |
| Newest first, no filter | 0.6 to 1.2 |
| New leads, longest wait first, which is how that stage opens | 0.3 to 0.4 |
| Every stage, longest wait first | 770 to 1465 |
| The same, a later page | 640 to 790 |
| Contacted or proposal, longest wait first | 86 to 222 |
| The leads of an import of 50 | 377 to 484 |
| The leads of an import of 20,000 | 65 to 98 |

Then there was no index for since when a lead is in its stage, or for the import it came from. Both are
worked out from the history, so Postgres looks at every lead that the other filters leave. New
leads have been in their stage since they came in, and there is an index for that. An index for
the others needed a migration.

Migration 10 has both indexes. An index cannot look into another table, so it holds the time of the
stages that the columns of a lead know, and the few open leads in the other two are still worked out
from the history. Nothing is stored that an older version of the API could forget to update.
Measured again on 27 December 2026, on the same 300,000 leads and tables, from the request to the
answer, 15 times each. In ms, first and median:

| List | before | now |
| --- | --- | --- |
| Every stage, longest wait first | 5309 / 643 | 1959 / 149 |
| Contacted, longest wait first | 175 / 47 | 16 / 6 |
| Proposal, longest wait first | 141 / 141 | 71 / 42 |
| Newest first | 21 / 8 | 10 / 8 |
| Whom to contact, the three numbers | | 1142 / 590 |
| Whom to contact, the first page | | 377 / 435 |
| Older than 30 days, quiet | | 843 / 314 |
| Lost reasons of a quarter | | 388 / 160 |

The first request is slow because the pages of the table are not in memory yet. Whom to contact looks
at the history of every open lead that was contacted, 32,000 here. With a few hundred open leads it
takes a few ms. The new index is 30 MB for 500,000 leads.

Deleting the leads of an import with 20,000 rows takes 0.5 to 4 seconds, and the same file can be
imported again after that. The hard case is right after the import, before Postgres has counted the new
rows. It then expects next to none in that organization. At first the page of the import took 32 seconds
and the deletion two and a half minutes. With the queries in `ingestion.sql` as they are now it was 0.3
and 1.4 seconds, measured with autovacuum switched off so that nothing was counted. Only in a database
where nothing was ever counted, so in the first minute of a new one, the deletion still took 25 seconds.
After 50 seconds, the limit of an import, it stops and nothing is deleted.

## How long the largest import takes

An import stops after 50 seconds. The limit was 50,000 rows at first. The test with a file
of that size took 35 to 43 seconds before both indexes and 31 to 61 with them. That is
the whole test, not only the import. It failed once, probably because of the 50 seconds.

The limit is now 20,000 rows. Three imports of that size, in seconds, only the request
itself, on the same laptop with both indexes, each into a new and empty database:

| File | 1 | 2 | 3 |
| --- | --- | --- | --- |
| Only the required columns, one event per lead | 4.6 | 5.8 | 5.9 |
| All columns except `lost_at`, five events per lead | 12.2 | 11.9 | 12.3 |

Nothing else was running, and I did not measure imports into a database that already has
a million leads. There it can still get close to 50 seconds: see the 8 to 40 seconds for
adding 20,000 leads above. `IMPORT_MAX_ROWS` changes the limit. Whoever raises it should
measure again.

## How fast the pages are

Lighthouse 13.9.1 as a phone, performance and accessibility, on 28 December 2026, with a production
build and the demo data of Biliar 88. Each cell is before → after: before is the web app of commit
a2e437e, after the one with everything in this release. Both ran at the same time with the same
API, and were measured in turns.

The five pages at the top were measured three times each, so those are medians with the three runs in
brackets. **The others are from one run each**: the laptop ran out of memory after it.

| Page | Performance | LCP | TBT | CLS | Transferred |
| --- | --- | --- | --- | --- | --- |
| All leads | 86 (78, 90, 86) → 91 (91, 88, 92) | 2.8 s | 406 ms → 243 ms | 0.045 | 219 kB → 224 kB |
| Whom to contact | 90 (80, 92, 90) → 91 (91, 91, 91) | 2.8 s → 2.9 s | 276 ms → 194 ms | 0.000 | 219 kB → 224 kB |
| One lead | 92 (92, 93, 92) → 92 (92, 91, 92) | 3.1 s → 3.2 s | 140 ms → 141 ms | 0.000 | 250 kB → 255 kB |
| Response | 93 (76, 93, 93) → 92 (92, 86, 93) | 2.8 s → 3.0 s | 192 ms → 166 ms | 0.026 → 0.016 | 221 kB → 225 kB |
| Members | 89 (89, 87, 89) → 92 (92, 92, 93) | 3.0 s | 153 ms | 0.119 → 0.000 | 242 kB → 244 kB |
| Overview | 90 → 89 | 2.9 s → 3.2 s | 238 ms → 239 ms | 0.055 → 0.000 | 226 kB → 230 kB |
| Sign in | 93 → 95 | 2.9 s → 2.8 s | 173 ms → 96 ms | 0.000 | 229 kB → 231 kB |
| Register | 96 → 96 | 2.6 s | 93 ms → 98 ms | 0.000 | 229 kB → 231 kB |
| Invite | 96 → 96 | 2.7 s → 2.6 s | 97 ms → 98 ms | 0.000 | 229 kB → 231 kB |
| Add a lead | 92 → 94 | 3.0 s | 156 ms → 118 ms | 0.000 | 238 kB → 243 kB |
| Import | 98 → 98 | 2.2 s | 107 ms → 113 ms | 0.000 | 198 kB → 200 kB |
| Sources and partners | 94 → 93 | 2.8 s → 2.9 s | 179 ms → 165 ms | 0.000 → 0.002 | 228 kB → 231 kB |
| Weeks | 95 → 94 | 2.6 s → 2.8 s | 163 ms → 137 ms | 0.029 → 0.008 | 214 kB → 217 kB |
| Settings | 95 → 94 | 2.8 s | 124 ms → 135 ms | 0.000 | 235 kB → 236 kB |
| Settings, sources | 94 → 94 | 2.8 s → 2.9 s | 133 ms → 122 ms | 0.000 | 240 kB → 243 kB |
| Settings, API keys | 94 → 92 | 2.9 s → 3.0 s | 131 ms → 168 ms | 0.000 | 243 kB → 245 kB |
| Settings, activity | 97 → 97 | 2.4 s → 2.5 s | 132 ms → 111 ms | 0.000 | 199 kB → 201 kB |

Accessibility is 100 everywhere, before and after.

- **A few points are noise.** An earlier round of the same two versions, one after the other instead of
  in turns, had the new one up to 40 points lower on one page and higher on others. Only the changes
  below stand out from that.
- **Lists:** every row made its own date formats, 0.3 ms each on the laptop and more on a phone. Now
  each format is made once.
- **Members:** the invites came first and jumped down when the list above them arrived. Now they wait
  for it.
- **Overview:** nothing moves anymore while it loads, because the empty boxes are as high as what goes
  into them.
- What is left is mostly the code itself: 200 to 255 kB on a slow 4G connection.

The next numbers are older, from 25 December 2026, and of pages that are others now. The overview and
the funnel are one page since then, and so are speed and timing. They stay for what they say about the
two changes.

Lighthouse 13.9.1, performance and accessibility, on 25 December 2026. Three runs per
page with the last 30 days of Biliar 88 from `make seed`, signed in. The score is the
median, with the three runs in brackets. The other columns are medians too.

The phone is simulated: a slow 4G connection and a CPU four times slower than the
laptop, which has a Pentium Gold 7505 and 8 GB of memory. The browser, the web server, the
API and Postgres all ran on it.

Each cell is before → after two changes: the code of the chart loads once the chart is
almost on the screen, and the answer to a refresh says who is signed in, so the page does
not ask for that separately. Before is the web app of commit 3f922ba. Both had the same,
new API and the same data.

Phone:

| Page | Performance | LCP | TBT | CLS | Transferred |
| --- | --- | --- | --- | --- | --- |
| Overview | 75 (68, 75, 78) → 91 (91, 92, 90) | 3.4 s → 3.1 s | 790 ms → 201 ms | 0.012 | 387 kB → 267 kB |
| Funnel | 89 (88, 93, 89) → 93 (90, 95, 93) | 3.1 s → 2.9 s | 239 ms → 169 ms | 0.012 | 257 kB |
| Speed | 92 (89, 92, 92) → 92 (92, 93, 92) | 3.1 s | 172 ms → 136 ms | 0.006 | 260 kB |
| Comparison | 93 (92, 93, 94) → 94 (92, 94, 94) | 3.0 s | 158 ms → 112 ms | 0.012 | 270 kB → 269 kB |
| Timing | 93 (94, 93, 93) → 94 (94, 93, 94) | 2.9 s → 3.0 s | 123 ms → 117 ms | 0.014 | 261 kB → 260 kB |
| Cohorts | 93 (94, 93, 91) → 94 (94, 91, 94) | 3.1 s → 2.9 s | 148 ms → 146 ms | 0.005 → 0.012 | 259 kB |

Desktop:

| Page | Performance | LCP | TBT | CLS | Transferred |
| --- | --- | --- | --- | --- | --- |
| Overview | 98 (98, 98, 98) → 99 (98, 99, 99) | 1.1 s → 0.9 s | 20 ms → 21 ms | 0.013 | 387 kB |
| Funnel | 100 (100, 99, 100) → 100 (99, 100, 100) | 0.8 s | 0 ms → 5 ms | 0.007 | 257 kB |
| Speed | 100 (100, 100, 100) → 100 (100, 99, 100) | 0.8 s | 0 ms → 2 ms | 0.007 | 260 kB |
| Comparison | 100 (100, 100, 100) | 0.7 s | 0 ms | 0.011 | 270 kB → 269 kB |
| Timing | 100 (100, 99, 100) → 100 (100, 100, 100) | 0.8 s | 0 ms | 0.008 | 261 kB → 260 kB |
| Cohorts | 100 (99, 100, 100) → 100 (100, 100, 100) | 0.8 s | 0 ms | 0.007 | 259 kB |

- Accessibility is 100 everywhere, before and after. That only means that the automatic
  checks found nothing. I did not try a real screen reader or a real phone. FCP is 0.8 or
  0.9 s on the phone and 0.2 or 0.3 s on the desktop for all of them.
- **The overview on a phone gained the most.** Nothing scrolls while Lighthouse measures,
  so the chart library is not loaded at all. That work is not gone, it comes when someone
  scrolls down to the chart. A second round of the new version gave 90 (90, 92, 90) and
  208 ms, so this is more than noise.
- On a desktop the chart is close enough to the first screen to load at once, as before.
- **What one request less is worth, these numbers do not say.** The other pages only have
  that change. They moved a little, mostly in the right direction, but the old ones were
  measured under other conditions, see the next point, and I did not repeat them. The
  browser does ask one time less before its reports, I looked at the requests. The gain is
  one round trip, so it depends on how far away the API is.
- The laptop ran out of memory halfway. The old pages, except the overview, were measured
  after that, with the API in a container instead of directly on the laptop.
- Asking for the chart library before the page has its numbers made it worse when I tried
  that on 24 December: LCP 4.0 and 4.1 s in two rounds against 3.3 s in one without.

To repeat it, with the API and the demo data running on port 8081:

```sh
docker build --target runtime -t corong-web-lighthouse web
docker run --rm -d --name corong-lighthouse -p 127.0.0.1:5180:8080 \
  -e API_UPSTREAM=host.docker.internal:8081 corong-web-lighthouse
make lighthouse                    # or PAGES='Overview Response'
docker stop corong-lighthouse
```

## What I changed

Each step was measured on top of the ones before it. The answers of the API stayed
the same byte for byte, unless a step says otherwise.

**1. Heatmap: count per quarter of an hour first.** Postgres worked out the local
time of every lead, twice. Now it counts the leads per quarter of an hour in UTC and
only works out the local time of those. This is exact because every timezone has been
a whole number of quarters away from UTC since 2000. A few places changed their
clocks one minute past the quarter, Canada's east coast until 2011 and one Antarctic
station until 2022. There, up to 14 minutes on the day of the change count for the
hour next to theirs.

p50 / p95 in ms, before with 50 requests and after with 10:

| Report | Period | Filter | Before | After |
| --- | --- | --- | --- | --- |
| heatmap | 30 days | no filter | 38 / 63 | 16 / 39 |
| heatmap | 30 days | compared | 80 / 112 | 23 / 46 |
| heatmap | 90 days | no filter | 122 / 188 | 49 / 119 |
| heatmap | 90 days | compared | 239 / 328 | 72 / 162 |
| heatmap | 18 months | no filter | 646 / 699 | 216 / 505 |
| heatmap | 18 months | compared | 783 / 1162 | 254 / 455 |

**2. Time series: read the events only when they are needed.** Only `qualified_rate`
needs to know where lost leads were lost. The other metrics no longer read
`lead_events` at all.

Before with 50 requests, after with 10:

| Report | Period | Filter | Before | After |
| --- | --- | --- | --- | --- |
| timeseries-leads | 30 days | no filter | 506 / 1032 | 57 / 161 |
| timeseries-leads | 30 days | compared | 512 / 735 | 150 / 241 |
| timeseries-leads | 90 days | no filter | 833 / 1380 | 147 / 236 |
| timeseries-leads | 90 days | compared | 921 / 1397 | 374 / 658 |
| timeseries-leads | 18 months | no filter | 2215 / 7082 | 993 / 1648 |
| timeseries-leads | 18 months | compared | 2051 / 2837 | 1257 / 2345 |

**3. Waiting times: `date_part` instead of `extract`.** `extract(epoch FROM ...)` gives
a `numeric`, which is slow to make and was turned into a `float8` right away.
`date_part` gives the `float8` directly. The gain is small, so I compared the two
queries with `EXPLAIN (ANALYZE, BUFFERS)`, taking turns, five times each. Median in ms:

| Query | 30 days | 90 days | 18 months |
| --- | --- | --- | --- |
| Median over time | 214 → 173 | 214 → 191 | 1215 → 989 |
| By source | 139 → 125 | 178 → 145 | 751 → 674 |
| By partner | 127 → 124 | 158 → 130 | 762 → 586 |
| Response time | 103 → 66 | 184 → 154 | 970 → 791 |

The overview uses it too.

**4. A partial index on lost events.** For every lost lead the funnel, the overview
and the qualified rate need the stage it was lost from, and to find it they read all
events of all organizations, even for 30 days. The index has only the `lost` events:
37 MB, next to 452 MB for the table itself. It is unique, because lost is the end
and a second row would count the lead twice.

Before with 10 to 50 requests, after with 10. The 18 months barely gain, because
there almost every lost lead is needed anyway, and those numbers vary a lot:

| Report | Period | Filter | Before | After |
| --- | --- | --- | --- | --- |
| overview | 30 days | no filter | 379 / 727 | 113 / 274 |
| overview | 90 days | no filter | 500 / 1568 | 372 / 467 |
| overview | 18 months | no filter | 1114 / 1331 | 1156 / 2850 |
| funnel | 30 days | no filter | 529 / 1455 | 106 / 167 |
| funnel | 90 days | no filter | 553 / 1292 | 204 / 352 |
| funnel | 18 months | no filter | 901 / 1572 | 636 / 1049 |
| timeseries-qualified | 30 days | no filter | 388 / 565 | 125 / 258 |
| timeseries-qualified | 90 days | no filter | 625 / 762 | 917 / 1583 |
| timeseries-qualified | 18 months | no filter | 1955 / 2382 | 1516 / 6736 |

**5. The columns of the reports in the index.** `leads_created_idx` found the leads of
a period, but each one was then fetched from the table. The index now also has the
source, the partner, the stage, the two times and the value, so the table is not read
at all. It replaces the old index: 126 MB instead of 73 MB, and it makes nothing else
redundant. It only works for pages that autovacuum has visited, so right after a large
import the reports are slower for a while.

Before with 10 to 50 requests, after with 10:

| Report | Period | Filter | Before | After |
| --- | --- | --- | --- | --- |
| overview | 30 days | no filter | 113 / 274 | 96 / 261 |
| overview | 90 days | no filter | 372 / 467 | 216 / 326 |
| funnel | 30 days | no filter | 106 / 167 | 57 / 107 |
| funnel | 90 days | no filter | 204 / 352 | 191 / 469 |
| timeseries-leads | 30 days | no filter | 57 / 161 | 83 / 121 |
| timeseries-leads | 90 days | no filter | 147 / 236 | 119 / 192 |
| timeseries-qualified | 30 days | no filter | 125 / 258 | 93 / 150 |
| timeseries-qualified | 90 days | no filter | 917 / 1583 | 269 / 430 |
| timeseries-wait | 30 days | no filter | 60 / 90 | 32 / 52 |
| timeseries-wait | 90 days | no filter | 186 / 247 | 160 / 259 |
| breakdown-source | 30 days | no filter | 47 / 89 | 24 / 37 |
| breakdown-source | 90 days | no filter | 138 / 166 | 98 / 140 |
| breakdown-partner | 30 days | no filter | 48 / 122 | 24 / 27 |
| breakdown-partner | 90 days | no filter | 222 / 462 | 98 / 154 |
| response-time | 30 days | no filter | 57 / 98 | 30 / 40 |
| response-time | 90 days | no filter | 164 / 312 | 121 / 182 |
| cohorts | 30 days | no filter | 66 / 154 | 28 / 29 |
| cohorts | 90 days | no filter | 149 / 475 | 96 / 141 |

**6. No JIT.** Postgres compiles a query when it expects a lot of work, and it
expects far too much from reports: it thinks 18 months in weeks are 600,000 groups
instead of 78. The connections of the API now turn this off. By itself that changes
little: with `EXPLAIN`, taking turns, the queries as they were gave the same times
with and without it, give or take the noise. But the next step needs it. Median in
ms for the queries of step 7:

| Query | Period | JIT on | JIT off |
| --- | --- | --- | --- |
| Numbers over time | 30 days | 320 | 53 |
| Numbers over time | 18 months | 694 | 221 |
| Cohorts | 30 days | 202 | 35 |
| Cohorts | 18 months | 329 | 151 |

**7. Time series and cohorts: one stretch of the index per bucket.** They used to work
out the local day of every lead and group by it. Now they work out when each day,
week or month starts and ends, and read exactly that part of the index. The medians
also gain because they sort many small groups that fit in memory instead of one large
one.

The answers are the same except where midnight happens twice, see "A known gap" in
[analytics.md](analytics.md). Before is the last measurement I had, with 10 to 50
requests, after with 10:

| Report | Period | Filter | Before | After |
| --- | --- | --- | --- | --- |
| timeseries-leads | 30 days | no filter | 83 / 121 | 18 / 26 |
| timeseries-leads | 90 days | no filter | 119 / 192 | 41 / 78 |
| timeseries-leads | 18 months | no filter | 993 / 1648 | 188 / 326 |
| timeseries-qualified | 30 days | no filter | 93 / 150 | 61 / 156 |
| timeseries-qualified | 90 days | no filter | 269 / 430 | 207 / 342 |
| timeseries-qualified | 18 months | no filter | 1516 / 6736 | 980 / 1132 |
| timeseries-wait | 30 days | no filter | 32 / 52 | 22 / 41 |
| timeseries-wait | 90 days | no filter | 160 / 259 | 44 / 51 |
| timeseries-wait | 18 months | no filter | 1044 / 1167 | 196 / 257 |
| cohorts | 30 days | no filter | 28 / 29 | 14 / 21 |
| cohorts | 90 days | no filter | 96 / 141 | 78 / 94 |
| cohorts | 18 months | no filter | 565 / 658 | 118 / 167 |

**8. Funnel: count first, then add the stages.** The query joined every lead to the list
of stages and counted afterwards. It now counts per stage first, which Postgres does
in parallel, and joins a handful of rows. With `EXPLAIN (ANALYZE, BUFFERS)`, old and
new taking turns, three times each, median in ms:

| Query | 30 days | 90 days | 18 months |
| --- | --- | --- | --- |
| Funnel | 150 → 97 | 335 → 133 | 671 → 391 |
