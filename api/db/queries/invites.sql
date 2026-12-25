-- name: CreateInvite :one
INSERT INTO invites (org_id, id, email, role, token_hash, expires_at, invited_by)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: ListOpenInvites :many
-- Expired ones too, so that someone notices and sends a new one.
SELECT sqlc.embed(i), u.display_name AS sender_name
FROM invites i
JOIN users u ON u.id = i.invited_by
WHERE i.org_id = $1 AND i.accepted_at IS NULL
ORDER BY i.expires_at DESC, i.id DESC;

-- name: GetOpenInvite :one
SELECT * FROM invites WHERE org_id = $1 AND id = $2 AND accepted_at IS NULL;

-- name: GetOpenInviteByEmail :one
SELECT * FROM invites WHERE org_id = $1 AND email = $2 AND accepted_at IS NULL;

-- name: DeleteOpenInvite :execrows
DELETE FROM invites WHERE org_id = $1 AND id = $2 AND accepted_at IS NULL;

-- name: ListOpenInviteSenders :many
-- The role is the one the sender has now, and empty if they are no longer a
-- member.
SELECT i.id, i.role, COALESCE(m.role, '')::text AS sender_role
FROM invites i
LEFT JOIN memberships m ON m.org_id = i.org_id AND m.user_id = i.invited_by
WHERE i.org_id = $1 AND i.accepted_at IS NULL
ORDER BY i.id;

-- name: GetInviteByToken :one
-- Runs before the organization is known: the token is what tells it.
SELECT * FROM invites
WHERE token_hash = @token_hash AND accepted_at IS NULL AND expires_at > @now::timestamptz;

-- name: AcceptInvite :execrows
-- The conditions again, because the invite may have been used, revoked or
-- replaced since it was read. No row means it was.
UPDATE invites SET accepted_at = @now::timestamptz
WHERE org_id = @org_id AND id = @id AND accepted_at IS NULL AND expires_at > @now;

-- name: IsMemberEmail :one
SELECT EXISTS (
    SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.org_id = @org_id AND u.email = @email
);
