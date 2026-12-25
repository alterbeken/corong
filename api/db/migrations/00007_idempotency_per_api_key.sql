-- +goose Up
-- Two senders of one organization can pick the same key without knowing of each
-- other. Rows from before do not say which API key they came with, so they go. A
-- batch that is sent again right across this migration is not recognized; only its
-- leads without an external_id are added twice.
DELETE FROM idempotency_keys;

ALTER TABLE idempotency_keys
    ADD COLUMN api_key_id uuid NOT NULL,
    DROP CONSTRAINT idempotency_keys_pkey,
    ADD PRIMARY KEY (org_id, api_key_id, key),
    ADD FOREIGN KEY (org_id, api_key_id) REFERENCES api_keys (org_id, id) ON DELETE RESTRICT;

-- +goose Down
-- Without the API key, two rows could have the same primary key.
DELETE FROM idempotency_keys;

ALTER TABLE idempotency_keys
    DROP CONSTRAINT idempotency_keys_pkey,
    DROP COLUMN api_key_id,
    ADD PRIMARY KEY (org_id, key);
