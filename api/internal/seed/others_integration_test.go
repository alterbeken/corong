//go:build integration

package seed

import (
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/testdb"
)

// everything returns all rows of all tables as text, so a changed column anywhere shows.
func everything(t *testing.T, pool *pgxpool.Pool) map[string][]string {
	t.Helper()
	query := func(sql string) []string {
		t.Helper()
		rows, err := pool.Query(t.Context(), sql)
		require.NoError(t, err)
		texts, err := pgx.CollectRows(rows, pgx.RowTo[string])
		require.NoError(t, err)
		return texts
	}
	all := map[string][]string{}
	for _, table := range query("SELECT tablename::text FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'goose_db_version'") {
		all[table] = query("SELECT t::text FROM " + pgx.Identifier{table}.Sanitize() + " t ORDER BY 1")
	}
	return all
}

// The deployed database is renewed every week without anybody watching.
func TestPostgresReplaceLeavesOthersAlone(t *testing.T) {
	t.Parallel()
	pool := testdb.New(t)
	ctx := t.Context()
	// A business with something in every table. It looks as much like the demo as it can:
	// the names, the sources and the address differ from it only a little.
	_, err := pool.Exec(ctx, `
		WITH o AS (INSERT INTO organizations (name, slug) VALUES ('Renovasi Rapi', 'demo-renovasi-rapi-2') RETURNING id),
		     u AS (INSERT INTO users (email, password_hash, display_name) VALUES ('pemilik2@renovasi.example', 'x', 'Sari Wulandari') RETURNING id),
		     m AS (INSERT INTO memberships (org_id, user_id, role) SELECT o.id, u.id, 'owner' FROM o, u RETURNING org_id AS org, user_id AS usr),
		     s AS (INSERT INTO sources (org_id, name, kind) SELECT org, 'WhatsApp', 'whatsapp' FROM m RETURNING id),
		     p AS (INSERT INTO partners (org_id, name) SELECT org, 'Tukang Pak Darma' FROM m RETURNING id),
		     l AS (INSERT INTO leads (org_id, source_id, partner_id, contact_name, contact_phone, contact_phone_hash, current_stage, created_at, follow_up_on)
		           SELECT org, s.id, p.id, 'Citra', '6281234567890', sha256('62'), 'new', now(), current_date FROM m, s, p RETURNING id),
		     e AS (INSERT INTO lead_events (org_id, lead_id, stage_to, occurred_at, actor_kind, actor_id) SELECT org, l.id, 'new', now(), 'user', usr FROM m, l),
		     n AS (INSERT INTO lead_notes (org_id, lead_id, body, created_by, created_at) SELECT org, l.id, 'Minta contoh', usr, now() FROM m, l),
		     z AS (INSERT INTO sessions (org_id, user_id, expires_at) SELECT org, usr, now() + interval '1 day' FROM m RETURNING id, org_id, user_id),
		     r AS (INSERT INTO refresh_tokens (session_id, token_hash) SELECT id, sha256('r') FROM z),
		     k AS (INSERT INTO api_keys (org_id, name, key_prefix, key_hash, require_signature, created_by, created_at)
		           SELECT org, 'Situs', 'ck_1', sha256('k'), false, usr, now() FROM m RETURNING org_id, id),
		     i AS (INSERT INTO idempotency_keys (org_id, api_key_id, key, request_hash, created_at) SELECT org_id, id, 'satu', sha256('i'), now() FROM k),
		     j AS (INSERT INTO import_jobs (org_id, filename, file_hash, total_rows, ok_rows, duplicate_rows, error_rows, errors, created_by, created_at)
		           SELECT org, 'a.csv', sha256('j'), 0, 0, 0, 0, '[]', usr, now() FROM m),
		     v AS (INSERT INTO invites (org_id, email, role, token_hash, expires_at, invited_by)
		           SELECT org, 'dewi@renovasi.example', 'viewer', sha256('v'), now(), usr FROM m)
		INSERT INTO audit_log (org_id, actor_user_id, action, entity, entity_id, created_at) SELECT org, usr, 'leads.exported', 'lead', org, now() FROM m`)
	// The keys reach across, and Postgres only checks them at the end of the statement.
	require.NoError(t, err)
	before := everything(t, pool)
	for table, rows := range before {
		require.NotEmpty(t, rows, "%s: this test has to have a row in every table", table)
	}

	opts := options()
	opts.Leads, opts.Replace = 300, true
	// The first time adds the demo, the next ones replace it.
	for run := range 3 {
		opts.Until = opts.Until.AddDate(0, 0, 7*run)
		_, err := Run(ctx, pool, opts)
		require.NoError(t, err)
		after := everything(t, pool)
		for table, rows := range before {
			assert.Subset(t, after[table], rows, "run %d changed %s of somebody else", run, table)
		}
		// Nothing of the demo ends up at the other business.
		for _, table := range append([]string{"lead_events", "lead_notes", "sessions"}, belongings...) {
			var theirs int
			require.NoError(t, pool.QueryRow(ctx, "SELECT count(*) FROM "+pgx.Identifier{table}.Sanitize()+
				" WHERE org_id = (SELECT id FROM organizations WHERE slug = 'demo-renovasi-rapi-2')").Scan(&theirs))
			assert.Equal(t, 1, theirs, "run %d, %s", run, table)
		}
	}

	// Somebody invited a demo account to a business of their own. Rather no new demo than
	// one that throws a member out there.
	_, err = pool.Exec(ctx, `
		INSERT INTO memberships (org_id, user_id, role)
		SELECT o.id, u.id, 'viewer' FROM organizations o, users u WHERE o.slug = 'demo-renovasi-rapi-2' AND u.email = 'akuntan@renovasi.example'`)
	require.NoError(t, err)
	before = everything(t, pool)
	_, err = Run(ctx, pool, opts)
	require.ErrorContains(t, err, "delete accounts")
	assert.Equal(t, before, everything(t, pool), "nothing at all was changed")
}
