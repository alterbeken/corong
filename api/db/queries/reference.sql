-- name: ListSources :many
SELECT * FROM sources WHERE org_id = $1 ORDER BY name;

-- name: CreateSource :one
INSERT INTO sources (org_id, id, name, kind, created_at)
VALUES ($1, $2, $3, $4, $5)
RETURNING *;

-- name: UpdateSource :one
-- A null argument leaves that column as it is.
UPDATE sources
SET name = COALESCE(sqlc.narg(name), name),
    kind = COALESCE(sqlc.narg(kind), kind)
WHERE org_id = @org_id AND id = @id
RETURNING *;

-- name: ListPartners :many
SELECT * FROM partners WHERE org_id = $1 ORDER BY name;

-- name: CreatePartner :one
INSERT INTO partners (org_id, id, name, created_at)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: UpdatePartner :one
UPDATE partners
SET name   = COALESCE(sqlc.narg(name), name),
    active = COALESCE(sqlc.narg(active), active)
WHERE org_id = @org_id AND id = @id
RETURNING *;
