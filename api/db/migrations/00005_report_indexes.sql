-- +goose Up
-- The reports ask of every lost lead at which stage it was lost. Unique, because
-- lost is the end: a second row would count the lead twice.
CREATE UNIQUE INDEX lead_events_lost_idx ON lead_events (org_id, lead_id) INCLUDE (stage_from) WHERE stage_to = 'lost';

-- +goose Down
DROP INDEX lead_events_lost_idx;
