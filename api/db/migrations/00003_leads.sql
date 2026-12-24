-- +goose Up
-- Off by default: without it only a keyed hash of a phone number is kept.
ALTER TABLE organizations ADD COLUMN store_contact_phones boolean NOT NULL DEFAULT false;

-- Primary keys start with org_id here, so other tables can point at a row
-- together with its organization, and no query finds a row by id alone.
CREATE TABLE sources (
    org_id     uuid        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    id         uuid        NOT NULL DEFAULT uuidv7(),
    name       citext      NOT NULL CHECK (char_length(name::text) BETWEEN 1 AND 80),
    kind       text        NOT NULL CHECK (kind IN ('website', 'whatsapp', 'referral', 'ads', 'other')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, id),
    UNIQUE (org_id, name)
);

CREATE TABLE partners (
    org_id     uuid        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    id         uuid        NOT NULL DEFAULT uuidv7(),
    name       citext      NOT NULL CHECK (char_length(name::text) BETWEEN 1 AND 80),
    active     boolean     NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, id),
    UNIQUE (org_id, name)
);

-- current_stage, first_contacted_at and closed_at repeat what lead_events says,
-- for fast filtering. created_at is when the lead came in, which for an import
-- is long before the row was written.
CREATE TABLE leads (
    org_id             uuid        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    id                 uuid        NOT NULL DEFAULT uuidv7(),
    external_id        text        CHECK (char_length(external_id) BETWEEN 1 AND 120),
    source_id          uuid        NOT NULL,
    partner_id         uuid,
    contact_name       text        NOT NULL CHECK (char_length(contact_name) BETWEEN 1 AND 120),
    contact_phone      text        CHECK (contact_phone ~ '^[0-9]{8,15}$'),
    contact_phone_hash bytea       CHECK (octet_length(contact_phone_hash) = 32),
    value_idr          bigint      CHECK (value_idr BETWEEN 0 AND 1000000000000),
    current_stage      text        NOT NULL CHECK (current_stage IN ('new', 'contacted', 'qualified', 'proposal', 'won', 'lost')),
    created_at         timestamptz NOT NULL,
    first_contacted_at timestamptz CHECK (first_contacted_at >= created_at),
    closed_at          timestamptz CHECK (closed_at >= created_at),
    PRIMARY KEY (org_id, id),
    UNIQUE (org_id, external_id),
    CONSTRAINT leads_source_fkey FOREIGN KEY (org_id, source_id) REFERENCES sources (org_id, id) ON DELETE RESTRICT,
    CONSTRAINT leads_partner_fkey FOREIGN KEY (org_id, partner_id) REFERENCES partners (org_id, id) ON DELETE RESTRICT,
    CHECK ((current_stage IN ('won', 'lost')) = (closed_at IS NOT NULL)),
    CHECK (current_stage = 'lost' OR (current_stage = 'new') = (first_contacted_at IS NULL)),
    CHECK (contact_phone IS NULL OR contact_phone_hash IS NOT NULL)
);

-- id at the end makes the order complete, which the cursor needs when several
-- leads came in at the same moment.
CREATE INDEX leads_created_idx ON leads (org_id, created_at DESC, id DESC);
CREATE INDEX leads_stage_created_idx ON leads (org_id, current_stage, created_at DESC, id DESC);
CREATE INDEX leads_source_created_idx ON leads (org_id, source_id, created_at DESC, id DESC);
CREATE INDEX leads_partner_created_idx ON leads (org_id, partner_id, created_at DESC, id DESC);
CREATE INDEX leads_phone_hash_idx ON leads (org_id, contact_phone_hash) WHERE contact_phone_hash IS NOT NULL;

-- Append-only: the application inserts, and rows only go when their lead does.
-- actor_id is a user, an API key or an import, depending on actor_kind. It has
-- no foreign key because it points at three tables.
CREATE TABLE lead_events (
    id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    org_id      uuid        NOT NULL,
    lead_id     uuid        NOT NULL,
    stage_from  text        CHECK (stage_from IN ('new', 'contacted', 'qualified', 'proposal')),
    stage_to    text        NOT NULL CHECK (stage_to IN ('new', 'contacted', 'qualified', 'proposal', 'won', 'lost')),
    occurred_at timestamptz NOT NULL,
    actor_kind  text        NOT NULL CHECK (actor_kind IN ('user', 'api_key', 'import')),
    actor_id    uuid        NOT NULL,
    meta        jsonb       NOT NULL DEFAULT '{}',
    FOREIGN KEY (org_id, lead_id) REFERENCES leads (org_id, id) ON DELETE CASCADE,
    CHECK ((stage_from IS NULL) = (stage_to = 'new'))
);

CREATE INDEX lead_events_org_occurred_idx ON lead_events (org_id, occurred_at);
CREATE INDEX lead_events_lead_occurred_idx ON lead_events (lead_id, occurred_at);

-- Never put contact data in meta. The log outlives the lead it is about.
CREATE TABLE audit_log (
    id            uuid        PRIMARY KEY DEFAULT uuidv7(),
    org_id        uuid        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    actor_user_id uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    action        text        NOT NULL,
    entity        text        NOT NULL,
    entity_id     uuid        NOT NULL,
    meta          jsonb       NOT NULL DEFAULT '{}',
    created_at    timestamptz NOT NULL
);

CREATE INDEX audit_log_org_created_idx ON audit_log (org_id, created_at DESC);

-- +goose Down
DROP TABLE audit_log;
DROP TABLE lead_events;
DROP TABLE leads;
DROP TABLE partners;
DROP TABLE sources;
ALTER TABLE organizations DROP COLUMN store_contact_phones;
