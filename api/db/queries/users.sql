-- name: CreateUser :execrows
-- Affects no rows when the email is already registered.
INSERT INTO users (id, email, password_hash, display_name, created_at, last_login_at)
VALUES (@id, @email, @password_hash, @display_name, @created_at, @created_at)
ON CONFLICT (email) DO NOTHING;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: SetLastLogin :exec
UPDATE users SET last_login_at = @last_login_at::timestamptz WHERE id = @id;

-- name: GetProfile :one
SELECT u.id, u.email, u.display_name, m.role,
       o.id AS org_id, o.name AS org_name, o.slug AS org_slug, o.plan AS org_plan, o.timezone AS org_timezone,
       o.store_contact_phones AS org_store_contact_phones
FROM memberships m
JOIN users u ON u.id = m.user_id
JOIN organizations o ON o.id = m.org_id
WHERE m.org_id = $1 AND m.user_id = $2;
