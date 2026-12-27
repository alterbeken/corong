-- +goose Up
-- Everything here is added, so the version of the API that is still running goes on
-- working: no column has to be filled in, and nothing new can refuse what it writes.

-- The day somebody promised to get in touch again. It only counts while the lead is
-- open. An API that does not know the column leaves it on a lead it closes, so whoever
-- reads it has to look at closed_at too. A constraint would stop that API.
ALTER TABLE leads ADD COLUMN follow_up_on date;

CREATE INDEX leads_follow_up_idx ON leads (org_id, follow_up_on, id) WHERE follow_up_on IS NOT NULL AND closed_at IS NULL;

-- Why a lead was lost. It is on the event and not on the lead, so undoing the move
-- takes it away, whichever version of the API does it.
ALTER TABLE lead_events
    ADD COLUMN lost_reason text CHECK (lost_reason IN ('price', 'no_reply', 'elsewhere', 'not_served', 'only_asking', 'other')),
    ADD COLUMN lost_reason_text text CHECK (char_length(lost_reason_text) BETWEEN 1 AND 100),
    ADD CONSTRAINT lead_events_reason_only_if_lost CHECK (lost_reason IS NULL OR stage_to = 'lost'),
    ADD CONSTRAINT lead_events_text_only_with_other CHECK (lost_reason_text IS NULL OR COALESCE(lost_reason, '') = 'other');

-- Free text about people. It goes with its lead and is never copied elsewhere.
CREATE TABLE lead_notes (
    org_id     uuid        NOT NULL,
    id         uuid        NOT NULL DEFAULT uuidv7(),
    lead_id    uuid        NOT NULL,
    body       text        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
    created_by uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL,
    PRIMARY KEY (org_id, id),
    CONSTRAINT lead_notes_lead_fkey FOREIGN KEY (org_id, lead_id) REFERENCES leads (org_id, id) ON DELETE CASCADE
);

CREATE INDEX lead_notes_lead_idx ON lead_notes (org_id, lead_id, created_at);

-- The order of the list by who waits the longest. The index works the time out from the
-- columns every version of the API writes. Only the history knows it for qualified and
-- proposal, so those leads are not in here.
CREATE INDEX leads_waiting_idx ON leads (
    org_id, (closed_at IS NOT NULL),
    (CASE current_stage WHEN 'new' THEN created_at WHEN 'contacted' THEN first_contacted_at ELSE closed_at END), id
) WHERE current_stage NOT IN ('qualified', 'proposal');

-- The leads of one import.
CREATE INDEX lead_events_import_idx ON lead_events (org_id, actor_id, lead_id) WHERE actor_kind = 'import' AND stage_to = 'new';

-- +goose Down
DROP INDEX lead_events_import_idx;
DROP INDEX leads_waiting_idx;
DROP TABLE lead_notes;
ALTER TABLE lead_events DROP COLUMN lost_reason_text, DROP COLUMN lost_reason;
DROP INDEX leads_follow_up_idx;
ALTER TABLE leads DROP COLUMN follow_up_on;
