-- name: CreateSession :exec
INSERT INTO sessions (id, org_id, user_id, user_agent, created_at, expires_at)
VALUES ($1, $2, $3, $4, $5, $6);

-- name: CreateRefreshToken :exec
INSERT INTO refresh_tokens (id, session_id, token_hash, created_at)
VALUES ($1, $2, $3, $4);

-- name: LockSessionByToken :one
-- Refresh and logout both start here. Holding the session row makes them take
-- turns, so a token cannot be issued while its session is being revoked.
SELECT * FROM sessions
WHERE id = (SELECT session_id FROM refresh_tokens WHERE token_hash = $1)
FOR UPDATE;

-- name: GetRefreshToken :one
-- Read this only after LockSessionByToken. In one statement with the lock,
-- used_at could be the value from before the wait.
SELECT * FROM refresh_tokens WHERE token_hash = $1;

-- name: LockActiveSession :one
SELECT * FROM sessions
WHERE id = @id AND org_id = @org_id AND user_id = @user_id AND revoked_at IS NULL AND expires_at > @now::timestamptz
FOR UPDATE;

-- name: MarkRefreshTokenUsed :exec
UPDATE refresh_tokens SET used_at = @used_at::timestamptz WHERE id = @id;

-- name: RevokeSession :exec
UPDATE sessions
SET revoked_at = @revoked_at::timestamptz, revoke_reason = @revoke_reason::text
WHERE id = @id AND org_id = @org_id AND revoked_at IS NULL;

-- name: GetActiveRole :one
-- Runs on every authenticated request. No row means the session was revoked or
-- expired, or the user is no longer a member.
SELECT m.role
FROM sessions s
JOIN memberships m ON m.org_id = s.org_id AND m.user_id = s.user_id
WHERE s.id = @session_id
  AND s.org_id = @org_id
  AND s.user_id = @user_id
  AND s.revoked_at IS NULL
  AND s.expires_at > @now::timestamptz;
