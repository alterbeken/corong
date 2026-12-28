-- name: ListAPIKeys :many
SELECT * FROM api_keys WHERE org_id = $1 ORDER BY created_at DESC, id DESC;

-- name: CountActiveAPIKeys :one
-- Read this only after LockOrganization, or two new keys do not see each other.
SELECT count(*) FROM api_keys WHERE org_id = $1 AND revoked_at IS NULL;

-- name: CreateAPIKey :one
INSERT INTO api_keys (org_id, id, name, key_prefix, key_hash, require_signature, created_by, created_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- name: RevokeAPIKey :execrows
UPDATE api_keys SET revoked_at = @revoked_at::timestamptz
WHERE org_id = @org_id AND id = @id AND revoked_at IS NULL;

-- name: GetAPIKeyByPrefix :one
-- Runs before the organization is known: the key is what tells it.
SELECT * FROM api_keys WHERE key_prefix = $1;

-- name: TouchAPIKey :exec
-- At most one write a minute per key, however often it is used.
UPDATE api_keys SET last_used_at = @used_at::timestamptz
WHERE org_id = @org_id AND id = @id
  AND (last_used_at IS NULL OR last_used_at < @unless_after::timestamptz);

-- name: ClaimIdempotencyKey :execrows
-- Waits for another request that is using the same key right now. No row means
-- the key was used before.
INSERT INTO idempotency_keys (org_id, api_key_id, key, request_hash, created_at)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (org_id, api_key_id, key) DO NOTHING;

-- name: GetIdempotencyKey :one
SELECT * FROM idempotency_keys WHERE org_id = $1 AND api_key_id = $2 AND key = $3;

-- name: SaveIdempotentResponse :exec
UPDATE idempotency_keys SET response_body = @response_body
WHERE org_id = @org_id AND api_key_id = @api_key_id AND key = @key;

-- name: CreateImportJob :one
INSERT INTO import_jobs (org_id, id, filename, file_hash, total_rows, ok_rows, duplicate_rows, error_rows,
                         errors, created_by, created_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
RETURNING *;

-- name: GetImportJob :one
SELECT * FROM import_jobs WHERE org_id = $1 AND id = $2;

-- name: GetImportOfFile :one
-- The import this file cannot be imported again for, and how many of its leads are left.
SELECT j.id, (SELECT count(*) FROM lead_events e
              WHERE e.org_id = j.org_id AND e.stage_to = 'new'
                AND e.actor_kind = 'import' AND e.actor_id = j.id) AS leads_left
FROM import_jobs j
WHERE j.org_id = @org_id AND j.file_hash = @file_hash AND j.ok_rows > 0;

-- name: ReleaseImportedFile :execrows
-- Lets a file be imported again. import_jobs_file_once_idx allows a hash once, so the
-- earlier import gets another one, made of the file and its own id. No row means that
-- someone else was faster.
UPDATE import_jobs SET file_hash = sha256(file_hash || uuid_send(id))
WHERE org_id = @org_id AND id = @id AND file_hash = @file_hash;

-- name: ListExistingExternalIDs :many
SELECT external_id::text FROM leads WHERE org_id = @org_id AND external_id = ANY(@external_ids::text[]);

-- name: LockImportJob :one
-- Two people who delete the leads of one import take turns, and so does an import that
-- wants to take over its file.
SELECT id FROM import_jobs WHERE org_id = @org_id AND id = @id FOR UPDATE;

-- name: CountImportedLeads :one
-- How many leads of an import are left, how many of them somebody has worked on since and how
-- many were won. The ids come from an array here and below. Right after an import Postgres
-- expects next to no rows of it, and a join with leads then takes minutes for a large one.
SELECT count(*) AS leads,
       count(*) FILTER (WHERE (l.follow_up_on IS NOT NULL AND l.closed_at IS NULL)
           OR EXISTS (SELECT 1 FROM lead_events e WHERE e.org_id = l.org_id AND e.lead_id = l.id AND e.actor_kind <> 'import')
           OR EXISTS (SELECT 1 FROM lead_notes n WHERE n.org_id = l.org_id AND n.lead_id = l.id)
           -- Only the log knows that somebody corrected a lead or took back a move of the file.
           OR l.id IN (SELECT a.entity_id FROM audit_log a WHERE a.org_id = @org_id AND a.action IN ('lead.updated', 'lead.move_undone'))) AS worked_on,
       count(*) FILTER (WHERE l.current_stage = 'won') AS won
FROM leads l
WHERE l.org_id = @org_id AND l.id = ANY(ARRAY(
    SELECT i.lead_id FROM lead_events i
    WHERE i.org_id = @org_id AND i.stage_to = 'new' AND i.actor_kind = 'import' AND i.actor_id = @import_id));

-- name: LockImportedLeads :exec
SELECT l.id FROM leads l
WHERE l.org_id = @org_id AND l.id = ANY(ARRAY(
    SELECT i.lead_id FROM lead_events i
    WHERE i.org_id = @org_id AND i.stage_to = 'new' AND i.actor_kind = 'import' AND i.actor_id = @import_id))
ORDER BY l.id
FOR UPDATE;

-- name: CountNewRows :exec
-- Postgres plans by what it last counted, and it only counts by itself a minute or so after a
-- lot has changed. In a business that has just begun, the page of its first import and the
-- deletion of its leads would read every event for every lead until then.
ANALYZE leads, lead_events;

-- name: PlanWithoutOrganization :exec
-- Until the end of the transaction. The events of each deleted lead are found with a query of
-- Postgres itself. Right after a large import it expects next to no events in this
-- organization and reads all of them for every single lead. Without looking at which
-- organization it is, it goes by the id of the lead.
SELECT set_config('plan_cache_mode', 'force_generic_plan', true);

-- name: DeleteImportedLeads :execrows
-- Their events and notes go with them.
DELETE FROM leads l
WHERE l.org_id = @org_id AND l.id = ANY(ARRAY(
    SELECT i.lead_id FROM lead_events i
    WHERE i.org_id = @org_id AND i.stage_to = 'new' AND i.actor_kind = 'import' AND i.actor_id = @import_id));
