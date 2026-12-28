-- name: InsertLeads :batchone
-- No row comes back when the organization already has a lead with this
-- external_id. That lead stays as it is.
INSERT INTO leads (org_id, id, external_id, source_id, partner_id, contact_name, contact_phone,
                   contact_phone_hash, value_idr, current_stage, created_at, first_contacted_at, closed_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
ON CONFLICT (org_id, external_id) DO NOTHING
RETURNING id;

-- name: InsertLeadEvents :copyfrom
INSERT INTO lead_events (org_id, lead_id, stage_from, stage_to, occurred_at, actor_kind, actor_id, meta, lost_reason, lost_reason_text)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);

-- name: ListLeadsNewest :many
-- One page of leads, newest first. Dates are days in the organization's
-- timezone and both ends count. The page starts after the lead in the cursor.
-- stage_since is when the lead reached the stage it is in. The columns know it for
-- most stages, and only the other two need an event. The event a lead came in with
-- names the import it is from. over_30 picks the open leads that are too old for
-- ListLeadsToContact: nothing happened to them from quiet_from on.
SELECT sqlc.embed(l), s.name AS source_name, p.name AS partner_name,
       (CASE
          WHEN l.current_stage = 'new' THEN l.created_at
          WHEN l.current_stage = 'contacted' THEN l.first_contacted_at
          WHEN l.current_stage IN ('won', 'lost') THEN l.closed_at
          ELSE (SELECT max(e.occurred_at) FROM lead_events e
                WHERE e.org_id = l.org_id AND e.lead_id = l.id AND e.stage_to = l.current_stage)
        END)::timestamptz AS stage_since
FROM leads l
JOIN sources s ON s.org_id = l.org_id AND s.id = l.source_id
LEFT JOIN partners p ON p.org_id = l.org_id AND p.id = l.partner_id
WHERE l.org_id = @org_id
  AND (sqlc.narg(stage)::text IS NULL OR l.current_stage = sqlc.narg(stage))
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
  AND (sqlc.narg(import_id)::uuid IS NULL OR EXISTS (
       SELECT 1 FROM lead_events i
       WHERE i.org_id = l.org_id AND i.lead_id = l.id AND i.stage_to = 'new'
         AND i.actor_kind = 'import' AND i.actor_id = sqlc.narg(import_id)))
  AND (sqlc.narg(lost_reason)::text IS NULL OR EXISTS (
       SELECT 1 FROM lead_events r
       WHERE r.org_id = l.org_id AND r.lead_id = l.id AND r.stage_to = 'lost'
         AND COALESCE(r.lost_reason, 'none') = sqlc.narg(lost_reason)))
  AND (sqlc.narg(over_30)::text IS NULL OR (
       l.closed_at IS NULL AND l.follow_up_on IS NULL
       AND (l.current_stage = 'new') = (sqlc.narg(over_30) = 'new')
       AND l.created_at < sqlc.narg(quiet_from)::timestamptz
       AND NOT EXISTS (SELECT 1 FROM lead_events a
                       WHERE a.org_id = l.org_id AND a.lead_id = l.id AND a.occurred_at >= sqlc.narg(quiet_from))
       AND (l.current_stage = 'new' OR NOT EXISTS (
            SELECT 1 FROM lead_notes n
            WHERE n.org_id = l.org_id AND n.lead_id = l.id AND n.created_at >= sqlc.narg(quiet_from)))))
  AND (sqlc.narg(from_date)::date IS NULL OR l.created_at >=
       sqlc.narg(from_date)::date::timestamp AT TIME ZONE (SELECT o.timezone FROM organizations o WHERE o.id = @org_id))
  AND (sqlc.narg(to_date)::date IS NULL OR l.created_at <
       (sqlc.narg(to_date)::date + 1)::timestamp AT TIME ZONE (SELECT o.timezone FROM organizations o WHERE o.id = @org_id))
  AND (sqlc.narg(search)::text IS NULL
       OR strpos(lower(l.contact_name), lower(sqlc.narg(search))) > 0
       OR strpos(lower(l.external_id), lower(sqlc.narg(search))) > 0
       OR l.contact_phone_hash = sqlc.narg(phone_hash)::bytea)
  AND (sqlc.narg(after_created_at)::timestamptz IS NULL
       OR (l.created_at, l.id) < (sqlc.narg(after_created_at)::timestamptz, sqlc.narg(after_id)::uuid))
ORDER BY l.created_at DESC, l.id DESC
LIMIT @max_rows;

-- name: ListLeadsOldest :many
-- The same page as ListLeadsNewest, read from the other end.
SELECT sqlc.embed(l), s.name AS source_name, p.name AS partner_name,
       (CASE
          WHEN l.current_stage = 'new' THEN l.created_at
          WHEN l.current_stage = 'contacted' THEN l.first_contacted_at
          WHEN l.current_stage IN ('won', 'lost') THEN l.closed_at
          ELSE (SELECT max(e.occurred_at) FROM lead_events e
                WHERE e.org_id = l.org_id AND e.lead_id = l.id AND e.stage_to = l.current_stage)
        END)::timestamptz AS stage_since
FROM leads l
JOIN sources s ON s.org_id = l.org_id AND s.id = l.source_id
LEFT JOIN partners p ON p.org_id = l.org_id AND p.id = l.partner_id
WHERE l.org_id = @org_id
  AND (sqlc.narg(stage)::text IS NULL OR l.current_stage = sqlc.narg(stage))
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
  AND (sqlc.narg(import_id)::uuid IS NULL OR EXISTS (
       SELECT 1 FROM lead_events i
       WHERE i.org_id = l.org_id AND i.lead_id = l.id AND i.stage_to = 'new'
         AND i.actor_kind = 'import' AND i.actor_id = sqlc.narg(import_id)))
  AND (sqlc.narg(lost_reason)::text IS NULL OR EXISTS (
       SELECT 1 FROM lead_events r
       WHERE r.org_id = l.org_id AND r.lead_id = l.id AND r.stage_to = 'lost'
         AND COALESCE(r.lost_reason, 'none') = sqlc.narg(lost_reason)))
  AND (sqlc.narg(over_30)::text IS NULL OR (
       l.closed_at IS NULL AND l.follow_up_on IS NULL
       AND (l.current_stage = 'new') = (sqlc.narg(over_30) = 'new')
       AND l.created_at < sqlc.narg(quiet_from)::timestamptz
       AND NOT EXISTS (SELECT 1 FROM lead_events a
                       WHERE a.org_id = l.org_id AND a.lead_id = l.id AND a.occurred_at >= sqlc.narg(quiet_from))
       AND (l.current_stage = 'new' OR NOT EXISTS (
            SELECT 1 FROM lead_notes n
            WHERE n.org_id = l.org_id AND n.lead_id = l.id AND n.created_at >= sqlc.narg(quiet_from)))))
  AND (sqlc.narg(from_date)::date IS NULL OR l.created_at >=
       sqlc.narg(from_date)::date::timestamp AT TIME ZONE (SELECT o.timezone FROM organizations o WHERE o.id = @org_id))
  AND (sqlc.narg(to_date)::date IS NULL OR l.created_at <
       (sqlc.narg(to_date)::date + 1)::timestamp AT TIME ZONE (SELECT o.timezone FROM organizations o WHERE o.id = @org_id))
  AND (sqlc.narg(search)::text IS NULL
       OR strpos(lower(l.contact_name), lower(sqlc.narg(search))) > 0
       OR strpos(lower(l.external_id), lower(sqlc.narg(search))) > 0
       OR l.contact_phone_hash = sqlc.narg(phone_hash)::bytea)
  AND (sqlc.narg(after_created_at)::timestamptz IS NULL
       OR (l.created_at, l.id) > (sqlc.narg(after_created_at)::timestamptz, sqlc.narg(after_id)::uuid))
ORDER BY l.created_at, l.id
LIMIT @max_rows;

-- name: ListLeadsWaiting :many
-- The same leads as ListLeadsNewest, those that have been in their stage the longest
-- first. Nobody waits for a lead that was won or lost, so those come last. The leads are
-- read in two parts. leads_waiting_idx has the order of the first one, as long as the
-- expression is written like there. For qualified and proposal only the history knows the
-- time, and open leads in these stages are few compared to all leads.
WITH matching AS NOT MATERIALIZED (
SELECT l.* FROM leads l
WHERE l.org_id = @org_id
  AND (sqlc.narg(stage)::text IS NULL OR l.current_stage = sqlc.narg(stage))
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
  AND (sqlc.narg(import_id)::uuid IS NULL OR EXISTS (
       SELECT 1 FROM lead_events i
       WHERE i.org_id = l.org_id AND i.lead_id = l.id AND i.stage_to = 'new'
         AND i.actor_kind = 'import' AND i.actor_id = sqlc.narg(import_id)))
  AND (sqlc.narg(lost_reason)::text IS NULL OR EXISTS (
       SELECT 1 FROM lead_events r
       WHERE r.org_id = l.org_id AND r.lead_id = l.id AND r.stage_to = 'lost'
         AND COALESCE(r.lost_reason, 'none') = sqlc.narg(lost_reason)))
  AND (sqlc.narg(over_30)::text IS NULL OR (
       l.closed_at IS NULL AND l.follow_up_on IS NULL
       AND (l.current_stage = 'new') = (sqlc.narg(over_30) = 'new')
       AND l.created_at < sqlc.narg(quiet_from)::timestamptz
       AND NOT EXISTS (SELECT 1 FROM lead_events a
                       WHERE a.org_id = l.org_id AND a.lead_id = l.id AND a.occurred_at >= sqlc.narg(quiet_from))
       AND (l.current_stage = 'new' OR NOT EXISTS (
            SELECT 1 FROM lead_notes n
            WHERE n.org_id = l.org_id AND n.lead_id = l.id AND n.created_at >= sqlc.narg(quiet_from)))))
  AND (sqlc.narg(from_date)::date IS NULL OR l.created_at >=
       sqlc.narg(from_date)::date::timestamp AT TIME ZONE (SELECT o.timezone FROM organizations o WHERE o.id = @org_id))
  AND (sqlc.narg(to_date)::date IS NULL OR l.created_at <
       (sqlc.narg(to_date)::date + 1)::timestamp AT TIME ZONE (SELECT o.timezone FROM organizations o WHERE o.id = @org_id))
  AND (sqlc.narg(search)::text IS NULL
       OR strpos(lower(l.contact_name), lower(sqlc.narg(search))) > 0
       OR strpos(lower(l.external_id), lower(sqlc.narg(search))) > 0
       OR l.contact_phone_hash = sqlc.narg(phone_hash)::bytea)
), known AS (
SELECT m.id, m.closed_at IS NOT NULL AS closed,
       (CASE m.current_stage WHEN 'new' THEN m.created_at WHEN 'contacted' THEN m.first_contacted_at ELSE m.closed_at END) AS since
FROM matching m
WHERE m.current_stage NOT IN ('qualified', 'proposal')
  -- Otherwise a list of one of these two would go through the whole index for nothing.
  AND COALESCE(sqlc.narg(stage), '') NOT IN ('qualified', 'proposal')
  AND (sqlc.narg(after_created_at)::timestamptz IS NULL
       OR (m.closed_at IS NOT NULL, (CASE m.current_stage WHEN 'new' THEN m.created_at WHEN 'contacted' THEN m.first_contacted_at ELSE m.closed_at END), m.id)
          > (@after_closed::boolean, sqlc.narg(after_created_at)::timestamptz, sqlc.narg(after_id)::uuid))
ORDER BY m.closed_at IS NOT NULL, (CASE m.current_stage WHEN 'new' THEN m.created_at WHEN 'contacted' THEN m.first_contacted_at ELSE m.closed_at END), m.id
LIMIT @max_rows
), from_history AS (
SELECT h.id, false AS closed, h.since
FROM (SELECT m.id, (SELECT max(e.occurred_at) FROM lead_events e
                    WHERE e.org_id = m.org_id AND e.lead_id = m.id AND e.stage_to = m.current_stage) AS since
      FROM matching m
      WHERE m.current_stage IN ('qualified', 'proposal')) h
WHERE sqlc.narg(after_created_at)::timestamptz IS NULL
   OR (false, h.since, h.id) > (@after_closed::boolean, sqlc.narg(after_created_at)::timestamptz, sqlc.narg(after_id)::uuid)
ORDER BY h.since, h.id
LIMIT @max_rows
), page AS (
SELECT id, closed, since FROM known
UNION ALL
SELECT id, closed, since FROM from_history
ORDER BY closed, since, id
LIMIT @max_rows
)
SELECT sqlc.embed(l), s.name AS source_name, p.name AS partner_name, w.since::timestamptz AS stage_since
FROM page w
JOIN leads l ON l.org_id = @org_id AND l.id = w.id
JOIN sources s ON s.org_id = l.org_id AND s.id = l.source_id
LEFT JOIN partners p ON p.org_id = l.org_id AND p.id = l.partner_id
ORDER BY w.closed, w.since, w.id;

-- name: ListLeadsToContact :many
-- Who has to be contacted today, each lead once: whoever was promised it, then new leads
-- nobody has talked to, then those that went quiet. A lead with a date later than today is
-- in none of them. docs/analytics.md has the rules, and CountLeadsToContact has the same.
WITH groups AS (
SELECT l.id, 1 AS part, (l.follow_up_on::timestamp AT TIME ZONE 'UTC')::timestamptz AS since
FROM leads l
WHERE l.org_id = @org_id AND l.closed_at IS NULL AND l.follow_up_on <= @today::date
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
UNION ALL
SELECT l.id, 2 AS part, l.created_at AS since
FROM leads l
WHERE l.org_id = @org_id AND l.current_stage = 'new' AND l.follow_up_on IS NULL AND l.created_at >= @quiet_from::timestamptz
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
UNION ALL
SELECT l.id, 3 AS part, a.at AS since
FROM leads l
CROSS JOIN LATERAL (
    SELECT greatest((SELECT max(e.occurred_at) FROM lead_events e WHERE e.org_id = l.org_id AND e.lead_id = l.id),
                    (SELECT max(n.created_at) FROM lead_notes n WHERE n.org_id = l.org_id AND n.lead_id = l.id))::timestamptz AS at
) a
WHERE l.org_id = @org_id AND l.current_stage IN ('contacted', 'qualified', 'proposal') AND l.follow_up_on IS NULL
  AND l.first_contacted_at < @quiet_to::timestamptz AND a.at >= @quiet_from::timestamptz AND a.at < @quiet_to::timestamptz
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
), page AS (
SELECT g.id, g.part, g.since FROM groups g
WHERE sqlc.narg(after_since)::timestamptz IS NULL
   OR (g.part, g.since, g.id) > (@after_part::int, sqlc.narg(after_since)::timestamptz, sqlc.narg(after_id)::uuid)
ORDER BY g.part, g.since, g.id
LIMIT @max_rows
)
SELECT sqlc.embed(l), s.name AS source_name, p.name AS partner_name,
       (CASE
          WHEN l.current_stage = 'new' THEN l.created_at
          WHEN l.current_stage = 'contacted' THEN l.first_contacted_at
          ELSE (SELECT max(e.occurred_at) FROM lead_events e
                WHERE e.org_id = l.org_id AND e.lead_id = l.id AND e.stage_to = l.current_stage)
        END)::timestamptz AS stage_since,
       w.part::int AS part, w.since::timestamptz AS since,
       -- The start of the last note. Both are empty together.
       COALESCE(left(n.body, 200), '')::text AS note_text, COALESCE(n.created_at, 'epoch')::timestamptz AS note_at
FROM page w
JOIN leads l ON l.org_id = @org_id AND l.id = w.id
JOIN sources s ON s.org_id = l.org_id AND s.id = l.source_id
LEFT JOIN partners p ON p.org_id = l.org_id AND p.id = l.partner_id
LEFT JOIN LATERAL (
    SELECT b.body, b.created_at FROM lead_notes b
    WHERE b.org_id = l.org_id AND b.lead_id = l.id
    ORDER BY b.created_at DESC, b.id DESC LIMIT 1
) n ON true
ORDER BY w.part, w.since, w.id;

-- name: CountLeadsToContact :one
-- How many leads ListLeadsToContact has in each group, and how many are left out of it
-- because they are older. The older ones are those of over_30 in the lists.
WITH picked AS (
SELECT l.id, l.org_id, l.current_stage, l.created_at, l.follow_up_on
FROM leads l
WHERE l.org_id = @org_id AND l.current_stage IN ('new', 'contacted', 'qualified', 'proposal')
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
), last AS (
SELECT p.current_stage, p.created_at, p.follow_up_on,
       CASE WHEN p.follow_up_on IS NULL AND p.current_stage <> 'new' THEN
           greatest((SELECT max(e.occurred_at) FROM lead_events e WHERE e.org_id = p.org_id AND e.lead_id = p.id),
                    (SELECT max(n.created_at) FROM lead_notes n WHERE n.org_id = p.org_id AND n.lead_id = p.id))
       END AS active_at
FROM picked p
)
SELECT count(*) FILTER (WHERE follow_up_on <= @today::date) AS due,
       count(*) FILTER (WHERE follow_up_on IS NULL AND current_stage = 'new' AND created_at >= @quiet_from::timestamptz) AS new,
       count(*) FILTER (WHERE active_at >= @quiet_from::timestamptz AND active_at < @quiet_to::timestamptz) AS quiet,
       count(*) FILTER (WHERE follow_up_on IS NULL AND current_stage = 'new' AND created_at < @quiet_from::timestamptz) AS new_over_30,
       count(*) FILTER (WHERE active_at < @quiet_from::timestamptz) AS quiet_over_30,
       EXISTS (SELECT 1 FROM leads o WHERE o.org_id = @org_id) AS any_leads
FROM last;

-- name: GetLead :one
SELECT sqlc.embed(l), s.name AS source_name, p.name AS partner_name,
       (CASE
          WHEN l.current_stage = 'new' THEN l.created_at
          WHEN l.current_stage = 'contacted' THEN l.first_contacted_at
          WHEN l.current_stage IN ('won', 'lost') THEN l.closed_at
          ELSE (SELECT max(e.occurred_at) FROM lead_events e
                WHERE e.org_id = l.org_id AND e.lead_id = l.id AND e.stage_to = l.current_stage)
        END)::timestamptz AS stage_since
FROM leads l
JOIN sources s ON s.org_id = l.org_id AND s.id = l.source_id
LEFT JOIN partners p ON p.org_id = l.org_id AND p.id = l.partner_id
WHERE l.org_id = @org_id AND l.id = @id;

-- name: CountOtherLeadsWithPhone :one
SELECT count(*) FROM leads
WHERE org_id = @org_id AND contact_phone_hash = @phone_hash::bytea AND id <> @id;

-- name: ListLeadEvents :many
-- The timeline of one lead, oldest first, with the name behind each actor.
SELECT e.id, e.stage_from, e.stage_to, e.occurred_at, e.actor_kind, e.meta, e.lost_reason, e.lost_reason_text,
       COALESCE(u.display_name, k.name, j.filename, '')::text AS actor_name
FROM lead_events e
LEFT JOIN users u ON e.actor_kind = 'user' AND u.id = e.actor_id
LEFT JOIN api_keys k ON e.actor_kind = 'api_key' AND k.org_id = e.org_id AND k.id = e.actor_id
LEFT JOIN import_jobs j ON e.actor_kind = 'import' AND j.org_id = e.org_id AND j.id = e.actor_id
WHERE e.org_id = @org_id AND e.lead_id = @lead_id
ORDER BY e.occurred_at, e.id;

-- name: LockLead :one
-- Two people moving the same lead take turns, so the second one is checked
-- against the stage the first one left behind.
SELECT * FROM leads WHERE org_id = @org_id AND id = @id FOR UPDATE;

-- name: ListLeadSteps :many
-- What a change to a lead has to respect, oldest first.
SELECT id, stage_from, stage_to, occurred_at, actor_kind, actor_id, meta, lost_reason, lost_reason_text FROM lead_events
WHERE org_id = @org_id AND lead_id = @lead_id
ORDER BY occurred_at, id;

-- name: ListStageTimes :many
-- When did each of these leads reach each stage, and why was it lost?
SELECT lead_id, stage_to, occurred_at, lost_reason, lost_reason_text FROM lead_events
WHERE org_id = @org_id AND lead_id = ANY(@lead_ids::uuid[]) AND stage_to <> 'new';

-- name: SetLeadState :exec
UPDATE leads
SET current_stage = @current_stage, first_contacted_at = @first_contacted_at,
    closed_at = @closed_at, value_idr = @value_idr, follow_up_on = @follow_up_on
WHERE org_id = @org_id AND id = @id;

-- name: UpdateLead :exec
UPDATE leads
SET contact_name = @contact_name, contact_phone = @contact_phone, contact_phone_hash = @contact_phone_hash,
    source_id = @source_id, partner_id = @partner_id, value_idr = @value_idr, created_at = @created_at
WHERE org_id = @org_id AND id = @id;

-- name: SetLeadArrival :exec
-- The event behind created_at.
UPDATE lead_events SET occurred_at = @occurred_at
WHERE org_id = @org_id AND lead_id = @lead_id AND stage_to = 'new';

-- name: SetFollowUp :exec
UPDATE leads SET follow_up_on = @follow_up_on WHERE org_id = @org_id AND id = @id;

-- name: ForgetMovedFollowUps :exec
-- A move keeps the day it took away, for whoever takes the move back. Once somebody picked or
-- removed a day afterwards, that is what counts.
UPDATE lead_events SET meta = meta - 'follow_up_on'
WHERE org_id = @org_id AND lead_id = @lead_id AND meta ? 'follow_up_on';

-- name: SetLostReason :exec
UPDATE lead_events SET lost_reason = @lost_reason, lost_reason_text = @lost_reason_text
WHERE org_id = @org_id AND lead_id = @lead_id AND stage_to = 'lost';

-- name: CountLeadNotes :one
SELECT count(*) FROM lead_notes WHERE org_id = @org_id AND lead_id = @lead_id;

-- name: ListLeadNotes :many
-- Oldest first, like the events.
SELECT n.id, n.body, n.created_at, u.display_name AS author_name
FROM lead_notes n
JOIN users u ON u.id = n.created_by
WHERE n.org_id = @org_id AND n.lead_id = @lead_id
ORDER BY n.created_at, n.id;

-- name: InsertLeadNote :exec
INSERT INTO lead_notes (org_id, id, lead_id, body, created_by, created_at)
VALUES ($1, $2, $3, $4, $5, $6);

-- name: DeleteLeadNote :execrows
DELETE FROM lead_notes WHERE org_id = @org_id AND lead_id = @lead_id AND id = @id;

-- name: DeleteLeadEvent :exec
DELETE FROM lead_events WHERE org_id = @org_id AND lead_id = @lead_id AND id = @id;

-- name: DeleteLead :one
-- Its events go with it.
DELETE FROM leads WHERE org_id = @org_id AND id = @id RETURNING current_stage, created_at;
