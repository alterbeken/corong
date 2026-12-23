-- name: InsertLeads :batchone
-- No row comes back when the organization already has a lead with this
-- external_id. That lead stays as it is.
INSERT INTO leads (org_id, id, external_id, source_id, partner_id, contact_name, contact_phone,
                   contact_phone_hash, value_idr, current_stage, created_at, first_contacted_at, closed_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
ON CONFLICT (org_id, external_id) DO NOTHING
RETURNING id;

-- name: InsertLeadEvents :copyfrom
INSERT INTO lead_events (org_id, lead_id, stage_from, stage_to, occurred_at, actor_kind, actor_id, meta)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: ListLeadsNewest :many
-- One page of leads, newest first. Dates are days in the organization's
-- timezone and both ends count. The page starts after the lead in the cursor.
SELECT sqlc.embed(l), s.name AS source_name, p.name AS partner_name
FROM leads l
JOIN sources s ON s.org_id = l.org_id AND s.id = l.source_id
LEFT JOIN partners p ON p.org_id = l.org_id AND p.id = l.partner_id
WHERE l.org_id = @org_id
  AND (sqlc.narg(stage)::text IS NULL OR l.current_stage = sqlc.narg(stage))
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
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
SELECT sqlc.embed(l), s.name AS source_name, p.name AS partner_name
FROM leads l
JOIN sources s ON s.org_id = l.org_id AND s.id = l.source_id
LEFT JOIN partners p ON p.org_id = l.org_id AND p.id = l.partner_id
WHERE l.org_id = @org_id
  AND (sqlc.narg(stage)::text IS NULL OR l.current_stage = sqlc.narg(stage))
  AND (sqlc.narg(source_id)::uuid IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(partner_id)::uuid IS NULL OR l.partner_id = sqlc.narg(partner_id))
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

-- name: GetLead :one
SELECT sqlc.embed(l), s.name AS source_name, p.name AS partner_name
FROM leads l
JOIN sources s ON s.org_id = l.org_id AND s.id = l.source_id
LEFT JOIN partners p ON p.org_id = l.org_id AND p.id = l.partner_id
WHERE l.org_id = @org_id AND l.id = @id;

-- name: CountOtherLeadsWithPhone :one
SELECT count(*) FROM leads
WHERE org_id = @org_id AND contact_phone_hash = @phone_hash::bytea AND id <> @id;

-- name: ListLeadEvents :many
-- The timeline of one lead, oldest first, with the name behind each actor.
SELECT e.id, e.stage_from, e.stage_to, e.occurred_at, e.actor_kind, e.meta,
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

-- name: LastLeadEventAt :one
SELECT occurred_at FROM lead_events
WHERE org_id = @org_id AND lead_id = @lead_id
ORDER BY occurred_at DESC LIMIT 1;

-- name: SetLeadState :exec
UPDATE leads
SET current_stage = @current_stage, first_contacted_at = @first_contacted_at,
    closed_at = @closed_at, value_idr = @value_idr
WHERE org_id = @org_id AND id = @id;

-- name: DeleteLead :one
-- Its events go with it.
DELETE FROM leads WHERE org_id = @org_id AND id = @id RETURNING current_stage, created_at;

-- name: InsertAuditEntry :exec
INSERT INTO audit_log (id, org_id, actor_user_id, action, entity, entity_id, meta, created_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);
