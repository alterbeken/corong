-- +goose Up
-- The same index as before, with the columns the reports read. They no longer
-- fetch every lead from the table, which is slow for leads spread all over it.
DROP INDEX leads_created_idx;
CREATE INDEX leads_created_idx ON leads (org_id, created_at DESC, id DESC)
    INCLUDE (source_id, partner_id, current_stage, first_contacted_at, closed_at, value_idr);

-- +goose Down
DROP INDEX leads_created_idx;
CREATE INDEX leads_created_idx ON leads (org_id, created_at DESC, id DESC);
