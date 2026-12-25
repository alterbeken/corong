-- +goose Up
-- The token is only in the email, the database has its hash. A revoked invite is
-- deleted, audit_log says that it existed.
CREATE TABLE invites (
    org_id      uuid        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    id          uuid        NOT NULL DEFAULT uuidv7(),
    email       citext      NOT NULL CHECK (char_length(email::text) BETWEEN 3 AND 254),
    role        text        NOT NULL CHECK (role IN ('owner', 'admin', 'viewer')),
    token_hash  bytea       NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    expires_at  timestamptz NOT NULL,
    accepted_at timestamptz,
    PRIMARY KEY (org_id, id)
);

-- One invite per address that still waits for an answer, expired or not.
CREATE UNIQUE INDEX invites_one_open_idx ON invites (org_id, email) WHERE accepted_at IS NULL;

-- +goose Down
DROP TABLE invites;
