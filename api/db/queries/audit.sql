-- name: InsertAuditEntry :exec
INSERT INTO audit_log (id, org_id, actor_user_id, action, entity, entity_id, meta, created_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: ListAuditLog :many
-- One page, newest first, starting after the entry in the cursor. The names are
-- looked up now and not kept in the log. An invite that was revoked has none
-- anymore.
SELECT a.id, a.actor_user_id, actor.display_name AS actor_name, a.action, a.entity, a.entity_id, a.meta, a.created_at,
       COALESCE(member.display_name, k.name, i.email::text, l.contact_name, j.filename, '')::text AS entity_name
FROM audit_log a
JOIN users actor ON actor.id = a.actor_user_id
LEFT JOIN users member ON a.entity = 'member' AND member.id = a.entity_id
LEFT JOIN api_keys k ON a.entity = 'api_key' AND k.org_id = a.org_id AND k.id = a.entity_id
LEFT JOIN invites i ON a.entity = 'invite' AND i.org_id = a.org_id AND i.id = a.entity_id
LEFT JOIN leads l ON a.entity = 'lead' AND l.org_id = a.org_id AND l.id = a.entity_id
LEFT JOIN import_jobs j ON a.entity = 'import' AND j.org_id = a.org_id AND j.id = a.entity_id
WHERE a.org_id = @org_id
  AND (sqlc.narg(after_created_at)::timestamptz IS NULL
       OR (a.created_at, a.id) < (sqlc.narg(after_created_at)::timestamptz, sqlc.narg(after_id)::uuid))
ORDER BY a.created_at DESC, a.id DESC
LIMIT @max_rows;
