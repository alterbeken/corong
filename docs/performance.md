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
