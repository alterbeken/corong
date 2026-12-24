# How fast the reports are

Measured on 24 December 2026 with a million leads, to find out which reports get
slow and why. The target is 300 ms.

## How I measured

- Data: `cmd/seed -scale=large`, 1,000,000 leads and 3.7 million events in two
  organizations. Every number here is for the larger one, Biliar 88, which got
  600,000 leads in the last 18 months. The seed adds the leads
  in random order, which is harder on Postgres than leads that arrive day by day.
- Postgres 18.7 from the image in `docker-compose.yml` with its default settings,
  in Docker on a Windows laptop with 8 GB of memory. The container sees 4 CPUs and
  4 GB. Tables are vacuumed first.
- One client that sends one request after the other, in the same container as the
  API and the database. The time includes checking the access token, JSON and the
  query that looks up the timezone. It does not include a network.
- Three requests of each kind are thrown away first, so the data is mostly in
  memory. The first report of the day is slower.
- The laptop was in use by other programs. Differences below a fifth mean
  little, and p95 is less certain than p50.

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
