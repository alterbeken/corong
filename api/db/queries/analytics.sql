-- Every report is about the leads that came in during a period, as they are now.
-- The previous period ends where the current one starts, so one query reads both
-- in a single stretch from scan_from to scan_to and tells them apart by
-- current_from. docs/analytics.md defines the numbers.

-- name: GetPeriodBounds :one
-- When does the period start and end, in the organization's own timezone?
-- The reports get the answer as plain times, because Postgres can then estimate
-- how many leads lie between them.
SELECT o.timezone,
       (sqlc.arg(first_day)::date::timestamp AT TIME ZONE o.timezone)::timestamptz AS scan_from,
       (sqlc.arg(from_date)::date::timestamp AT TIME ZONE o.timezone)::timestamptz AS current_from,
       ((sqlc.arg(to_date)::date + 1)::timestamp AT TIME ZONE o.timezone)::timestamptz AS scan_to
FROM organizations o
WHERE o.id = @org_id;

-- name: Overview :many
-- How many leads came in, and what became of them? Qualified counts leads that
-- got at least that far. For a lost lead only the event that lost it knows how
-- far it was. One row per period, also when no lead came in.
WITH periods AS (
    SELECT true AS is_current UNION ALL SELECT false
), picked AS (
    SELECT l.created_at >= @current_from::timestamptz AS is_current, l.current_stage, l.value_idr,
           COALESCE(e.stage_from, l.current_stage) AS furthest,
           extract(epoch FROM l.first_contacted_at - l.created_at)::float8 AS wait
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
)
SELECT p.is_current::bool AS is_current,
       COALESCE(c.leads, 0)::bigint AS leads,
       COALESCE(c.contacted, 0)::bigint AS contacted,
       COALESCE(c.qualified, 0)::bigint AS qualified,
       COALESCE(c.won, 0)::bigint AS won,
       COALESCE(c.lost, 0)::bigint AS lost,
       COALESCE(c.revenue_idr, 0)::bigint AS revenue_idr,
       COALESCE(c.won_without_value, 0)::bigint AS won_without_value,
       c.median_wait
FROM periods p
LEFT JOIN counted c ON c.is_current = p.is_current;
