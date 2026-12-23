-- +goose Up
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE organizations (
    id         uuid        PRIMARY KEY DEFAULT uuidv7(),
    name       text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    slug       text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    plan       text        NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
    timezone   text        NOT NULL DEFAULT 'Asia/Jakarta' CHECK (timezone <> ''),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id            uuid        PRIMARY KEY DEFAULT uuidv7(),
    email         citext      NOT NULL UNIQUE CHECK (char_length(email::text) BETWEEN 3 AND 254),
    password_hash text        NOT NULL,
    display_name  text        NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 120),
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

-- RESTRICT: removing an organization or a user has to be spelled out step by
-- step, so one stray DELETE cannot take a whole tenant with it.
CREATE TABLE memberships (
    org_id     uuid        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    role       text        NOT NULL CHECK (role IN ('owner', 'admin', 'viewer')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, user_id)
);

CREATE INDEX memberships_user_id_idx ON memberships (user_id);

-- One row per login. The foreign key goes to the membership rather than the
-- user, so removing someone from an organization also ends their sessions there.
CREATE TABLE sessions (
    id            uuid        PRIMARY KEY DEFAULT uuidv7(),
    org_id        uuid        NOT NULL,
    user_id       uuid        NOT NULL,
    user_agent    text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    expires_at    timestamptz NOT NULL CHECK (expires_at > created_at),
    revoked_at    timestamptz,
    revoke_reason text        CHECK (revoke_reason IN ('logout', 'token_reuse')),
    FOREIGN KEY (org_id, user_id) REFERENCES memberships (org_id, user_id) ON DELETE CASCADE,
    CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);

CREATE INDEX sessions_org_id_user_id_idx ON sessions (org_id, user_id);

-- Used tokens stay in the table: a second use of one is how theft is noticed.
CREATE TABLE refresh_tokens (
    id         uuid        PRIMARY KEY DEFAULT uuidv7(),
    session_id uuid        NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    token_hash bytea       NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT now(),
    used_at    timestamptz
);

-- At most one usable token per session, whatever the application does.
CREATE UNIQUE INDEX refresh_tokens_one_unused_idx ON refresh_tokens (session_id) WHERE used_at IS NULL;

-- The partial unique index only covers unused tokens, so it does not help find all tokens of one session.
CREATE INDEX refresh_tokens_session_id_idx ON refresh_tokens (session_id);

-- +goose Down
DROP TABLE refresh_tokens;
DROP TABLE sessions;
DROP TABLE memberships;
DROP TABLE users;
DROP TABLE organizations;
DROP EXTENSION citext;
