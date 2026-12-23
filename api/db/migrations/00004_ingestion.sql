-- +goose Up
-- key_prefix finds the row, key_hash decides. The key itself is shown once.
CREATE TABLE api_keys (
    org_id            uuid        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    id                uuid        NOT NULL DEFAULT uuidv7(),
    name              text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    key_prefix        text        NOT NULL UNIQUE,
    key_hash          bytea       NOT NULL CHECK (octet_length(key_hash) = 32),
    require_signature boolean     NOT NULL,
    created_by        uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    created_at        timestamptz NOT NULL,
    last_used_at      timestamptz,
    revoked_at        timestamptz,
    PRIMARY KEY (org_id, id)
);

-- Written in the same transaction as the leads, so a key is only here if the
-- leads are too.
CREATE TABLE idempotency_keys (
    org_id          uuid        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    key             text        NOT NULL CHECK (char_length(key) BETWEEN 1 AND 200),
    request_hash    bytea       NOT NULL CHECK (octet_length(request_hash) = 32),
    response_body   jsonb,
    created_at      timestamptz NOT NULL,
    PRIMARY KEY (org_id, key)
);

-- errors has the row, column and problem of rejected lines, never their content.
CREATE TABLE import_jobs (
    org_id         uuid        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    id             uuid        NOT NULL DEFAULT uuidv7(),
    filename       text        NOT NULL CHECK (char_length(filename) BETWEEN 1 AND 255),
    file_hash      bytea       NOT NULL CHECK (octet_length(file_hash) = 32),
    total_rows     integer     NOT NULL,
    ok_rows        integer     NOT NULL CHECK (ok_rows >= 0),
    duplicate_rows integer     NOT NULL CHECK (duplicate_rows >= 0),
    error_rows     integer     NOT NULL CHECK (error_rows >= 0),
    errors         jsonb       NOT NULL,
    created_by     uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    created_at     timestamptz NOT NULL,
    PRIMARY KEY (org_id, id),
    CHECK (total_rows = ok_rows + duplicate_rows + error_rows)
);

-- A file that added leads cannot be imported again. One that added none can,
-- for example after the missing source was created.
CREATE UNIQUE INDEX import_jobs_file_once_idx ON import_jobs (org_id, file_hash) WHERE ok_rows > 0;

-- +goose Down
DROP TABLE import_jobs;
DROP TABLE idempotency_keys;
DROP TABLE api_keys;
