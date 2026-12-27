//go:build integration

package seed

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/testdb"
)

func options() Options {
	return Options{ //nolint:gosec // throwaway database
		Seed: 1, Leads: 12_000, Until: until, Secret: []byte(strings.Repeat("d", 32)),
		OwnerPassword: "sebelas gajah menari", ViewerPassword: "lihat lihat saja dulu",
	}
}

func TestPostgresPasswords(t *testing.T) {
	t.Parallel()
	pool := testdb.New(t)
	opts := options()
	opts.Leads = 100
	accounts, err := Run(t.Context(), pool, opts)
	require.NoError(t, err)
	for _, account := range accounts {
		var hash string
		require.NoError(t, pool.QueryRow(t.Context(), "SELECT password_hash FROM users WHERE email = $1", account.Email).Scan(&hash))
		for password, role := range map[string]string{opts.OwnerPassword: "owner", opts.ViewerPassword: "viewer"} {
			match, err := auth.VerifyPassword(hash, password)
			require.NoError(t, err)
			assert.Equal(t, account.Role == role, match, "%s with the password for %s", account.Email, role)
		}
	}
}

// The web app gives out the colors by ID, and they should be the same after every renewal.
func TestPostgresSourcesKeepTheirOrder(t *testing.T) {
	t.Parallel()
	pool := testdb.New(t)
	opts := options()
	opts.Leads = 100
	_, err := Run(t.Context(), pool, opts)
	require.NoError(t, err)
	for _, p := range profiles {
		var names, want []string
		require.NoError(t, pool.QueryRow(t.Context(),
			"SELECT array_agg(s.name ORDER BY s.id) FROM sources s JOIN organizations o ON o.id = s.org_id WHERE o.slug = $1", p.slug).Scan(&names))
		for _, source := range p.sources {
			want = append(want, source.name)
		}
		assert.Equal(t, want, names)
	}
}

func TestPostgresReplace(t *testing.T) {
	t.Parallel()
	pool := testdb.New(t)
	ctx := t.Context()
	count := func(sql string, args ...any) (n int) {
		t.Helper()
		require.NoError(t, pool.QueryRow(ctx, sql, args...).Scan(&n))
		return n
	}
	exec := func(sql string) {
		t.Helper()
		_, err := pool.Exec(ctx, sql)
		require.NoError(t, err)
	}
	// A business of someone else has to come out of it untouched.
	exec(`
		WITH o AS (INSERT INTO organizations (name, slug) VALUES ('Salon Ayu', 'salon-ayu') RETURNING id),
		     u AS (INSERT INTO users (email, password_hash, display_name) VALUES ('ayu@salon.example', 'x', 'Ayu Lestari') RETURNING id),
		     m AS (INSERT INTO memberships (org_id, user_id, role) SELECT o.id, u.id, 'owner' FROM o, u),
		     s AS (INSERT INTO sources (org_id, name, kind) SELECT id, 'WhatsApp', 'whatsapp' FROM o RETURNING org_id, id)
		INSERT INTO leads (org_id, source_id, contact_name, current_stage, created_at) SELECT org_id, id, 'Citra', 'new', now() FROM s`)

	opts := options()
	opts.Leads, opts.Replace = 1_000, true
	_, err := Run(ctx, pool, opts)
	require.NoError(t, err, "there is nothing to replace yet")

	// What visitors and the owner leave behind, one row in every table.
	exec(`
		WITH m AS (SELECT o.id AS org, u.id AS usr FROM organizations o
		           JOIN memberships ON org_id = o.id AND role = 'owner' JOIN users u ON u.id = user_id WHERE o.slug LIKE 'demo-%'),
		     s AS (INSERT INTO sessions (org_id, user_id, expires_at) SELECT org, usr, now() + interval '1 day' FROM m RETURNING id),
		     r AS (INSERT INTO refresh_tokens (session_id, token_hash) SELECT id, sha256(id::text::bytea) FROM s),
		     k AS (INSERT INTO api_keys (org_id, name, key_prefix, key_hash, require_signature, created_by, created_at)
		           SELECT org, 'Situs', org::text, sha256('k'), false, usr, now() FROM m RETURNING org_id, id),
		     i AS (INSERT INTO idempotency_keys (org_id, api_key_id, key, request_hash, created_at)
		           SELECT org_id, id, 'satu', sha256('i'), now() FROM k),
		     j AS (INSERT INTO import_jobs (org_id, filename, file_hash, total_rows, ok_rows, duplicate_rows, error_rows, errors, created_by, created_at)
		           SELECT org, 'a.csv', sha256('j'), 0, 0, 0, 0, '[]', usr, now() FROM m),
		     v AS (INSERT INTO invites (org_id, email, role, token_hash, expires_at, invited_by)
		           SELECT org, 'dewi@renovasi.example', 'viewer', sha256(org::text::bytea), now(), usr FROM m)
		INSERT INTO audit_log (org_id, actor_user_id, action, entity, entity_id, created_at) SELECT org, usr, 'leads.exported', 'lead', org, now() FROM m`)
	require.Equal(t, 2, count("SELECT count(*) FROM audit_log"))

	later := opts
	later.Until = opts.Until.AddDate(0, 3, 0)
	_, err = Run(ctx, pool, later)
	require.NoError(t, err)
	assert.Equal(t, 1_001, count("SELECT count(*) FROM leads"))
	assert.Equal(t, 5, count("SELECT count(*) FROM users"))
	assert.Equal(t, 3, count("SELECT count(*) FROM organizations"))
	assert.Positive(t, count("SELECT count(*) FROM leads WHERE external_id IS NOT NULL AND created_at >= $1", opts.Until))
	for _, table := range []string{"sessions", "refresh_tokens", "api_keys", "idempotency_keys", "import_jobs", "invites", "audit_log"} {
		assert.Zero(t, count("SELECT count(*) FROM "+table), table)
	}
	assert.Equal(t, 1, count("SELECT count(*) FROM leads JOIN organizations o ON o.id = org_id WHERE slug = 'salon-ayu'"))

	// Someone else owns the organization with that name.
	exec("UPDATE users SET email = 'orang@lain.example' WHERE email = 'pemilik@biliar.example'")
	organizations := func() (ids []uuid.UUID) {
		t.Helper()
		require.NoError(t, pool.QueryRow(ctx, "SELECT array_agg(id ORDER BY slug) FROM organizations").Scan(&ids))
		return ids
	}
	before := organizations()
	_, err = Run(ctx, pool, later)
	require.ErrorIs(t, err, ErrNotTheDemo)
	assert.Equal(t, 1_001, count("SELECT count(*) FROM leads"))
	assert.Equal(t, before, organizations(), "neither of the two was replaced")
}

func TestPostgresRun(t *testing.T) {
	t.Parallel()
	pool := testdb.New(t)
	opts := options()
	accounts, err := Run(t.Context(), pool, opts)
	require.NoError(t, err)
	assert.Len(t, accounts, 4)

	count := func(sql string) (n int) {
		require.NoError(t, pool.QueryRow(t.Context(), sql).Scan(&n))
		return n
	}
	assert.Equal(t, 12_000, count("SELECT count(*) FROM leads"))
	assert.Zero(t, count("SELECT count(*) FROM leads WHERE contact_phone IS NOT NULL"))
	assert.Zero(t, count(`
		SELECT count(*) FROM leads l
		WHERE current_stage <> (SELECT stage_to FROM lead_events e WHERE e.lead_id = l.id ORDER BY occurred_at DESC, id DESC LIMIT 1)`))

	_, err = Run(t.Context(), pool, opts)
	require.ErrorIs(t, err, ErrAlreadySeeded)
	assert.Equal(t, 12_000, count("SELECT count(*) FROM leads"), "a second run changes nothing")
}

// Making the new data takes most of a run, and visitors are in the demo meanwhile.
func TestPostgresReplaceKeepsNobodyWaiting(t *testing.T) {
	t.Parallel()
	pool := testdb.New(t)
	ctx := t.Context()
	opts := options()
	opts.Replace = true
	_, err := Run(ctx, pool, opts)
	require.NoError(t, err)

	replaced := make(chan error, 1)
	go func() {
		_, err := Run(ctx, pool, opts)
		replaced <- err
	}()
	// What a sign-in does: it locks the account and its membership.
	signIn := func() error {
		return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			_, err := tx.Exec(ctx, `
				SET LOCAL lock_timeout = '2s';
				UPDATE users SET last_login_at = now() WHERE email = 'akuntan@renovasi.example';
				INSERT INTO sessions (org_id, user_id, expires_at)
				SELECT org_id, user_id, now() + interval '1 day' FROM memberships JOIN users u ON u.id = user_id
				WHERE u.email = 'akuntan@renovasi.example'`)
			return err
		})
	}
	signIns := 0
	for {
		select {
		case err := <-replaced:
			require.NoError(t, err)
			assert.Greater(t, signIns, 5)
			var left int
			require.NoError(t, pool.QueryRow(ctx, "SELECT count(*) FROM users WHERE email LIKE 'next-%'").Scan(&left))
			assert.Zero(t, left)
			return
		case <-time.After(20 * time.Millisecond):
			// Exactly while the accounts change places a sign-in can find neither.
			var pgErr *pgconn.PgError
			if err := signIn(); errors.As(err, &pgErr) && pgErr.Code == "55P03" {
				t.Fatal("a sign-in waited for the lock")
			}
			signIns++
		}
	}
}

// A sign-in locks the account and then the organization. Taking them the other way round
// ends with one of the two being thrown out.
func TestPostgresReplaceWaitsForASignIn(t *testing.T) {
	t.Parallel()
	pool := testdb.New(t)
	ctx := t.Context()
	opts := options()
	opts.Leads, opts.Replace = 100, true
	_, err := Run(ctx, pool, opts)
	require.NoError(t, err)

	replaced := make(chan error, 1)
	require.NoError(t, pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "UPDATE users SET last_login_at = now() WHERE email = 'akuntan@renovasi.example'")
		require.NoError(t, err)
		go func() {
			_, err := Run(ctx, pool, opts)
			replaced <- err
		}()
		require.Eventually(t, func() bool {
			var waiting int
			err := pool.QueryRow(ctx, "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'").Scan(&waiting)
			return err == nil && waiting == 1
		}, 20*time.Second, 20*time.Millisecond)
		_, err = tx.Exec(ctx, `
			INSERT INTO sessions (org_id, user_id, expires_at)
			SELECT org_id, user_id, now() + interval '1 day' FROM memberships JOIN users u ON u.id = user_id
			WHERE u.email = 'akuntan@renovasi.example'`)
		return err
	}))
	require.NoError(t, <-replaced)
}
