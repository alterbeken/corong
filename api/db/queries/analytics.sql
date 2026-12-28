-- Every report is about the leads that came in during a period, as they are now.
-- The previous period ends where the current one starts, so one query reads both
-- in a single stretch from scan_from to scan_to and tells them apart by
-- current_from. docs/analytics.md defines the numbers.

-- name: GetPeriodBounds :one
-- When does the period start and end, in the organization's own timezone?
-- The reports get the answer as plain times, because Postgres can then estimate
-- how many leads lie between them. first_lead_at is when the very first lead came
-- in, whatever the filters: a period from before that is not all there.
SELECT o.timezone,
       (sqlc.arg(first_day)::date::timestamp AT TIME ZONE o.timezone)::timestamptz AS scan_from,
       (sqlc.arg(from_date)::date::timestamp AT TIME ZONE o.timezone)::timestamptz AS current_from,
       ((sqlc.arg(to_date)::date + 1)::timestamp AT TIME ZONE o.timezone)::timestamptz AS scan_to,
       f.created_at AS first_lead_at
FROM organizations o
LEFT JOIN leads f ON f.org_id = o.id
     AND f.id = (SELECT l.id FROM leads l WHERE l.org_id = o.id ORDER BY l.created_at LIMIT 1)
WHERE o.id = @org_id;

-- name: Overview :many
-- How many leads came in, and what became of them? Qualified counts leads that
-- got at least that far. For a lost lead only the event that lost it knows how
-- far it was. One row per period, also when no lead came in.
-- closed is about other leads: those that were won during the period, whenever
-- they came in. Its conditions are spelled like leads_waiting_idx, which finds them.
WITH periods AS (
    SELECT true AS is_current UNION ALL SELECT false
), picked AS (
    SELECT l.created_at >= @current_from::timestamptz AS is_current, l.current_stage, l.value_idr,
           COALESCE(e.stage_from, l.current_stage) AS furthest,
           date_part('epoch', l.first_contacted_at - l.created_at) AS wait
    FROM leads l
    LEFT JOIN lead_events e ON e.org_id = l.org_id AND e.lead_id = l.id AND e.stage_to = 'lost'
    WHERE l.org_id = @org_id AND l.created_at >= @scan_from AND l.created_at < @scan_to
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
), counted AS (
    SELECT is_current,
           count(*) AS leads,
           count(wait) AS contacted,
           count(*) FILTER (WHERE furthest IN ('qualified', 'proposal', 'won')) AS qualified,
           count(*) FILTER (WHERE current_stage = 'won') AS won,
           count(*) FILTER (WHERE current_stage = 'lost') AS lost,
           sum(value_idr) FILTER (WHERE current_stage = 'won') AS revenue_idr,
           count(*) FILTER (WHERE current_stage = 'won' AND value_idr IS NULL) AS won_without_value,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY wait) AS median_wait
    FROM picked
    GROUP BY is_current
), closed AS (
    SELECT l.closed_at >= @current_from::timestamptz AS is_current,
           count(*) AS leads, sum(l.value_idr) AS revenue_idr, count(*) FILTER (WHERE l.value_idr IS NULL) AS without_value
    FROM leads l
    WHERE l.org_id = @org_id AND l.current_stage = 'won' AND l.closed_at IS NOT NULL
      AND (CASE l.current_stage WHEN 'new' THEN l.created_at WHEN 'contacted' THEN l.first_contacted_at ELSE l.closed_at END) >= @scan_from
      AND (CASE l.current_stage WHEN 'new' THEN l.created_at WHEN 'contacted' THEN l.first_contacted_at ELSE l.closed_at END) < @scan_to
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
    GROUP BY 1
)
SELECT p.is_current::bool AS is_current,
       COALESCE(c.leads, 0)::bigint AS leads,
       COALESCE(c.contacted, 0)::bigint AS contacted,
       COALESCE(c.qualified, 0)::bigint AS qualified,
       COALESCE(c.won, 0)::bigint AS won,
       COALESCE(c.lost, 0)::bigint AS lost,
       COALESCE(c.revenue_idr, 0)::bigint AS revenue_idr,
       COALESCE(c.won_without_value, 0)::bigint AS won_without_value,
       c.median_wait,
       COALESCE(w.leads, 0)::bigint AS closed_leads,
       COALESCE(w.revenue_idr, 0)::bigint AS closed_revenue_idr,
       COALESCE(w.without_value, 0)::bigint AS closed_without_value
FROM periods p
LEFT JOIN counted c ON c.is_current = p.is_current
LEFT JOIN closed w ON w.is_current = p.is_current;

-- name: Funnel :many
-- How many leads reached each stage, and where did the others stop? A lead that
-- skipped a stage counts as having passed it. Every lead stops at one stage: it
-- was lost there, or it is still there. Whoever got further also reached the
-- stages before, so reached adds up from the last stage to the first. The leads
-- are counted before the stages are joined, because that can run in parallel.
WITH periods AS (
    SELECT true AS is_current UNION ALL SELECT false
), stages AS (
    SELECT 1 AS position, 'new' AS stage
    UNION ALL SELECT 2, 'contacted'
    UNION ALL SELECT 3, 'qualified'
    UNION ALL SELECT 4, 'proposal'
    UNION ALL SELECT 5, 'won'
), furthest AS (
    SELECT l.created_at >= @current_from::timestamptz AS is_current,
           l.current_stage = 'lost' AS lost,
           COALESCE(e.stage_from, l.current_stage) AS stage,
           count(*) AS leads
    FROM leads l
    LEFT JOIN lead_events e ON e.org_id = l.org_id AND e.lead_id = l.id AND e.stage_to = 'lost'
    WHERE l.org_id = @org_id AND l.created_at >= @scan_from AND l.created_at < @scan_to
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
    GROUP BY 1, 2, 3
), stopped AS (
    SELECT p.is_current, s.position, s.stage,
           COALESCE(sum(f.leads), 0) AS leads,
           COALESCE(sum(f.leads) FILTER (WHERE f.lost), 0) AS lost
    FROM periods p
    CROSS JOIN stages s
    LEFT JOIN furthest f ON f.is_current = p.is_current AND f.stage = s.stage
    GROUP BY p.is_current, s.position, s.stage
), reached AS (
    SELECT is_current, position, stage, leads, lost,
           sum(leads) OVER (PARTITION BY is_current ORDER BY position DESC) AS reached
    FROM stopped
)
SELECT is_current::bool AS is_current,
       stage::text AS stage,
       reached::bigint AS reached,
       lost::bigint AS lost_here,
       (CASE WHEN stage = 'won' THEN 0 ELSE leads - lost END)::bigint AS open_here,
       COALESCE(lag(reached) OVER in_order, 0)::bigint AS reached_before,
       (first_value(reached) OVER in_order)::bigint AS entered
FROM reached
WINDOW in_order AS (PARTITION BY is_current ORDER BY position)
ORDER BY is_current DESC, position;

-- name: TimeseriesCounts :many
-- How do the numbers move from day to day, week to week or month to month? Days
-- are those of the organization, weeks start on Monday, and a bucket without
-- leads is there with zeros. The first and last bucket are cut to the period.
-- Every bucket reads its own stretch of the index, which is much faster than
-- working out the local day of each lead and grouping by it. qualified only means
-- something with with_qualified, because it has to read the events.
WITH periods AS (
    SELECT true AS is_current, sqlc.arg(from_date)::date AS first_day, sqlc.arg(to_date)::date AS last_day
    UNION ALL
    SELECT false AS is_current, sqlc.arg(first_day)::date AS first_day, sqlc.arg(from_date)::date - 1 AS last_day
    WHERE sqlc.arg(first_day)::date < sqlc.arg(from_date)::date
), buckets AS (
    SELECT p.is_current,
           greatest(starts::date, p.first_day) AS first_day,
           least((starts + ('1 ' || @granularity::text)::interval)::date - 1, p.last_day) AS last_day
    FROM periods p
    CROSS JOIN LATERAL generate_series(
        date_trunc(@granularity::text, p.first_day::timestamp), p.last_day::timestamp, ('1 ' || @granularity::text)::interval
    ) AS starts
)
SELECT b.is_current::bool AS is_current, b.first_day::date AS first_day, b.last_day::date AS last_day,
       c.leads, c.contacted, c.qualified, c.won,
       COALESCE(c.revenue_idr, 0)::bigint AS revenue_idr
FROM buckets b
CROSS JOIN LATERAL (
    SELECT count(*) AS leads,
           count(l.first_contacted_at) AS contacted,
           count(*) FILTER (WHERE COALESCE(e.stage_from, l.current_stage) IN ('qualified', 'proposal', 'won')) AS qualified,
           count(*) FILTER (WHERE l.current_stage = 'won') AS won,
           sum(l.value_idr) FILTER (WHERE l.current_stage = 'won') AS revenue_idr
    FROM leads l
    LEFT JOIN lead_events e ON @with_qualified::boolean AND e.org_id = l.org_id AND e.lead_id = l.id AND e.stage_to = 'lost'
    WHERE l.org_id = @org_id
      AND l.created_at >= b.first_day::timestamp AT TIME ZONE @timezone::text
      AND l.created_at < (b.last_day + 1)::timestamp AT TIME ZONE @timezone::text
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
) c
ORDER BY b.is_current DESC, b.first_day;

-- name: TimeseriesWait :many
-- Does the first contact come sooner or later than before? The median per
-- bucket, which means nothing where contacted is 0. Separate from
-- TimeseriesCounts because a median has to sort the leads.
WITH periods AS (
    SELECT true AS is_current, sqlc.arg(from_date)::date AS first_day, sqlc.arg(to_date)::date AS last_day
    UNION ALL
    SELECT false AS is_current, sqlc.arg(first_day)::date AS first_day, sqlc.arg(from_date)::date - 1 AS last_day
    WHERE sqlc.arg(first_day)::date < sqlc.arg(from_date)::date
), buckets AS (
    SELECT p.is_current,
           greatest(starts::date, p.first_day) AS first_day,
           least((starts + ('1 ' || @granularity::text)::interval)::date - 1, p.last_day) AS last_day
    FROM periods p
    CROSS JOIN LATERAL generate_series(
        date_trunc(@granularity::text, p.first_day::timestamp), p.last_day::timestamp, ('1 ' || @granularity::text)::interval
    ) AS starts
)
SELECT b.is_current::bool AS is_current, b.first_day::date AS first_day, b.last_day::date AS last_day,
       c.contacted,
       COALESCE(c.median_wait, 0)::float8 AS median_wait
FROM buckets b
CROSS JOIN LATERAL (
    SELECT count(l.first_contacted_at) AS contacted,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY date_part('epoch', l.first_contacted_at - l.created_at)) AS median_wait
    FROM leads l
    WHERE l.org_id = @org_id
      AND l.created_at >= b.first_day::timestamp AT TIME ZONE @timezone::text
      AND l.created_at < (b.last_day + 1)::timestamp AT TIME ZONE @timezone::text
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
) c
ORDER BY b.is_current DESC, b.first_day;

-- name: BreakdownBySource :many
-- Which source brings the leads, and which one brings the customers? Sources
-- without a lead in the period are left out. median_wait means nothing where
-- contacted is 0.
WITH counted AS (
    SELECT l.created_at >= @current_from::timestamptz AS is_current, l.source_id,
           count(*) AS leads,
           count(*) FILTER (WHERE l.current_stage = 'won') AS won,
           count(*) FILTER (WHERE l.current_stage = 'lost') AS lost,
           sum(l.value_idr) FILTER (WHERE l.current_stage = 'won') AS revenue_idr,
           count(*) FILTER (WHERE l.current_stage = 'won' AND l.value_idr IS NULL) AS won_without_value,
           count(l.first_contacted_at) AS contacted,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY date_part('epoch', l.first_contacted_at - l.created_at)) AS median_wait
    FROM leads l
    WHERE l.org_id = @org_id AND l.created_at >= @scan_from AND l.created_at < @scan_to
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
    GROUP BY 1, 2
)
SELECT c.is_current::bool AS is_current, s.id, s.name,
       c.leads,
       (c.leads / sum(c.leads) OVER (PARTITION BY c.is_current))::float8 AS share,
       c.won, c.lost,
       COALESCE(c.revenue_idr, 0)::bigint AS revenue_idr,
       c.won_without_value, c.contacted,
       COALESCE(c.median_wait, 0)::float8 AS median_wait
FROM counted c
JOIN sources s ON s.org_id = @org_id AND s.id = c.source_id
ORDER BY c.is_current DESC, c.leads DESC, s.name;

-- name: BreakdownByPartner :many
-- Which partner turns leads into customers, and who is slow to answer? The same
-- as BreakdownBySource, but leads without a partner get a row of their own.
WITH counted AS (
    SELECT l.created_at >= @current_from::timestamptz AS is_current, l.partner_id,
           count(*) AS leads,
           count(*) FILTER (WHERE l.current_stage = 'won') AS won,
           count(*) FILTER (WHERE l.current_stage = 'lost') AS lost,
           sum(l.value_idr) FILTER (WHERE l.current_stage = 'won') AS revenue_idr,
           count(*) FILTER (WHERE l.current_stage = 'won' AND l.value_idr IS NULL) AS won_without_value,
           count(l.first_contacted_at) AS contacted,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY date_part('epoch', l.first_contacted_at - l.created_at)) AS median_wait
    FROM leads l
    WHERE l.org_id = @org_id AND l.created_at >= @scan_from AND l.created_at < @scan_to
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
    GROUP BY 1, 2
)
SELECT c.is_current::bool AS is_current, c.partner_id, p.name,
       c.leads,
       (c.leads / sum(c.leads) OVER (PARTITION BY c.is_current))::float8 AS share,
       c.won, c.lost,
       COALESCE(c.revenue_idr, 0)::bigint AS revenue_idr,
       c.won_without_value, c.contacted,
       COALESCE(c.median_wait, 0)::float8 AS median_wait
FROM counted c
LEFT JOIN partners p ON p.org_id = @org_id AND p.id = c.partner_id
ORDER BY c.is_current DESC, c.leads DESC, p.name;

-- name: ResponseTime :many
-- Do leads that are contacted sooner win more often? Buckets are numbered from 1
-- and start at the times in starts. Bucket 0 has the leads nobody contacted. The
-- row without a bucket is for the whole period, with the median and p90,
-- which mean nothing where contacted is 0.
WITH waits AS (
    SELECT l.created_at >= @current_from::timestamptz AS is_current,
           l.current_stage = 'won' AS won, l.current_stage = 'lost' AS lost,
           date_part('epoch', l.first_contacted_at - l.created_at) AS wait
    FROM leads l
    WHERE l.org_id = @org_id AND l.created_at >= @scan_from AND l.created_at < @scan_to
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
), sorted AS (
    SELECT is_current, won, lost, wait, COALESCE(width_bucket(wait, @starts::float8[]), 0) AS bucket
    FROM waits
)
SELECT is_current::bool AS is_current,
       (grouping(bucket) = 1)::bool AS is_total,
       COALESCE(bucket, 0)::int AS bucket,
       count(*) AS leads,
       count(wait) AS contacted,
       count(*) FILTER (WHERE won) AS won,
       count(*) FILTER (WHERE lost) AS lost,
       COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY wait), 0)::float8 AS median_wait,
       COALESCE(percentile_cont(0.9) WITHIN GROUP (ORDER BY wait), 0)::float8 AS p90_wait
FROM sorted
GROUP BY GROUPING SETS ((is_current, bucket), (is_current))
ORDER BY is_current DESC, is_total, bucket;

-- name: Heatmap :many
-- On which weekdays and at what hours do leads come in, on the clock of the
-- organization? Always 168 rows per period, Monday is 1. The leads are counted
-- per quarter of an hour first, because working out the local time of every
-- single lead is slow. Since 2000 every timezone has been a whole number of
-- quarters away from UTC.
WITH periods AS (
    SELECT true AS is_current UNION ALL SELECT false
), quarters AS (
    SELECT l.created_at >= @current_from::timestamptz AS is_current,
           date_bin('15 minutes', l.created_at, 'epoch'::timestamptz) AS starts_at,
           count(*) AS leads
    FROM leads l
    WHERE l.org_id = @org_id AND l.created_at >= @scan_from AND l.created_at < @scan_to
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
    GROUP BY 1, 2
), counted AS (
    SELECT is_current, extract(isodow FROM local_time)::int AS weekday, extract(hour FROM local_time)::int AS hour,
           sum(leads) AS leads
    FROM (
        SELECT is_current, leads, starts_at AT TIME ZONE @timezone::text AS local_time FROM quarters
    ) arrivals
    GROUP BY 1, 2, 3
)
SELECT p.is_current::bool AS is_current, day_number::int AS weekday, clock_hour::int AS hour,
       COALESCE(c.leads, 0)::bigint AS leads
FROM periods p
CROSS JOIN generate_series(1, 7) AS day_number
CROSS JOIN generate_series(0, 23) AS clock_hour
LEFT JOIN counted c ON c.is_current = p.is_current AND c.weekday = day_number AND c.hour = clock_hour
ORDER BY p.is_current DESC, day_number, clock_hour;

-- name: Cohorts :many
-- Of the leads that came in during one week, how many were won within 7, 14 and
-- 30 days? Days are 24 hours on each lead's own clock. ends_at is when the
-- week is over: until 7, 14 or 30 days after that, the count can still
-- grow. Weeks start on Monday and are cut to the period. Every week reads its own
-- stretch of the index, as in TimeseriesCounts.
WITH periods AS (
    SELECT true AS is_current, sqlc.arg(from_date)::date AS first_day, sqlc.arg(to_date)::date AS last_day
    UNION ALL
    SELECT false AS is_current, sqlc.arg(first_day)::date AS first_day, sqlc.arg(from_date)::date - 1 AS last_day
    WHERE sqlc.arg(first_day)::date < sqlc.arg(from_date)::date
), weeks AS (
    SELECT p.is_current,
           greatest(starts::date, p.first_day) AS first_day,
           least(starts::date + 6, p.last_day) AS last_day
    FROM periods p
    CROSS JOIN LATERAL generate_series(date_trunc('week', p.first_day::timestamp), p.last_day::timestamp, interval '7 days') AS starts
)
SELECT w.is_current::bool AS is_current,
       w.first_day::date AS first_day,
       w.last_day::date AS last_day,
       ((w.last_day + 1)::timestamp AT TIME ZONE @timezone::text)::timestamptz AS ends_at,
       c.leads, c.won_7d, c.won_14d, c.won_30d
FROM weeks w
CROSS JOIN LATERAL (
    SELECT count(*) AS leads,
           count(*) FILTER (WHERE l.current_stage = 'won' AND l.closed_at < l.created_at + interval '168 hours') AS won_7d,
           count(*) FILTER (WHERE l.current_stage = 'won' AND l.closed_at < l.created_at + interval '336 hours') AS won_14d,
           count(*) FILTER (WHERE l.current_stage = 'won' AND l.closed_at < l.created_at + interval '720 hours') AS won_30d
    FROM leads l
    WHERE l.org_id = @org_id
      AND l.created_at >= w.first_day::timestamp AT TIME ZONE @timezone::text
      AND l.created_at < (w.last_day + 1)::timestamp AT TIME ZONE @timezone::text
      AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
      AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
) c
ORDER BY w.is_current DESC, w.first_day;

-- name: LostReasons :many
-- Why were leads lost? The same leads as lost in Overview. An empty reason is one that
-- nobody gave.
SELECT COALESCE(e.lost_reason, 'none')::text AS reason, count(*) AS leads
FROM leads l
LEFT JOIN lead_events e ON e.org_id = l.org_id AND e.lead_id = l.id AND e.stage_to = 'lost'
WHERE l.org_id = @org_id AND l.current_stage = 'lost' AND l.created_at >= @scan_from AND l.created_at < @scan_to
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
GROUP BY 1
ORDER BY 2 DESC, 1;
