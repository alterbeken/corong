-- +goose Up
-- Until now only the audit log said who sent an invite.
ALTER TABLE invites ADD COLUMN invited_by uuid REFERENCES users (id) ON DELETE RESTRICT;

UPDATE invites i SET invited_by = a.actor_user_id
FROM audit_log a
WHERE a.org_id = i.org_id AND a.entity = 'invite' AND a.entity_id = i.id AND a.action = 'invite.created';

-- Fails if an invite has no entry, which cannot happen: both are written in one
-- transaction.
ALTER TABLE invites ALTER COLUMN invited_by SET NOT NULL;

-- +goose Down
ALTER TABLE invites DROP COLUMN invited_by;
