-- name: CreateOrganization :execrows
-- Affects no rows when the slug is taken, so the caller can try another one
-- without aborting the transaction.
INSERT INTO organizations (id, name, slug, created_at)
VALUES ($1, $2, $3, $4)
ON CONFLICT (slug) DO NOTHING;

-- name: GetOrganization :one
SELECT * FROM organizations WHERE id = $1;

-- name: UpdateOrganization :one
-- A null argument leaves that column as it is.
UPDATE organizations
SET name     = COALESCE(sqlc.narg(name), name),
    timezone = COALESCE(sqlc.narg(timezone), timezone),
    store_contact_phones = COALESCE(sqlc.narg(store_contact_phones), store_contact_phones)
WHERE id = @id
RETURNING *;

-- name: LockOrganization :one
-- Everything that counts rows of an organization before it changes them starts
-- here, so that two of them take turns. Adding rows that point at the
-- organization does not have to wait for it.
SELECT * FROM organizations WHERE id = $1 FOR NO KEY UPDATE;

-- name: CreateMembership :exec
INSERT INTO memberships (org_id, user_id, role, created_at)
VALUES ($1, $2, $3, $4);

-- name: GetOldestMembership :one
-- Decides which organization a login opens. It runs before the organization is
-- known, which is why it filters on the user only. The lock keeps the membership
-- from being removed before the session that points at it exists.
SELECT * FROM memberships
WHERE user_id = $1
ORDER BY created_at, org_id
LIMIT 1
FOR KEY SHARE;

-- name: ListMembers :many
SELECT u.id, u.email, u.display_name, m.role, m.created_at AS joined_at
FROM memberships m
JOIN users u ON u.id = m.user_id
WHERE m.org_id = $1
ORDER BY m.created_at, u.id;
