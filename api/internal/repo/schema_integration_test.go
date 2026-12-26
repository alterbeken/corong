//go:build integration

package repo_test

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/db"
	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
	"github.com/alterbeken/corong/api/internal/testdb"
)

// The rules the schema holds up by itself, without help from the services.
func TestPostgresSchemaRules(t *testing.T) {
	pool := testdb.New(t)
	store := repo.NewStore(pool)
	ctx := t.Context()
	now := time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)

	org := domain.OrgID(uuid.New())
	otherOrg := domain.OrgID(uuid.New())
	user := domain.UserID(uuid.New())
	session := domain.SessionID(uuid.New())
	for id, slug := range map[domain.OrgID]string{org: "renovasi-rapi", otherOrg: "biliar-88"} {
		n, err := store.CreateOrganization(ctx, queries.CreateOrganizationParams{ID: id, Name: slug, Slug: slug, CreatedAt: now})
		require.NoError(t, err)
		require.EqualValues(t, 1, n)
	}
	_, err := store.CreateUser(ctx, queries.CreateUserParams{ID: user, Email: "sari@renovasirapi.id", PasswordHash: "x", DisplayName: "Sari", CreatedAt: now})
	require.NoError(t, err)
	require.NoError(t, store.CreateMembership(ctx, queries.CreateMembershipParams{OrgID: org, UserID: user, Role: domain.RoleOwner, CreatedAt: now}))
	require.NoError(t, store.CreateSession(ctx, queries.CreateSessionParams{ID: session, OrgID: org, UserID: user, CreatedAt: now, ExpiresAt: now.Add(time.Hour)}))

	token := func(b byte) queries.CreateRefreshTokenParams {
		hash := make([]byte, 32)
		hash[0] = b
		return queries.CreateRefreshTokenParams{ID: uuid.New(), SessionID: session, TokenHash: hash, CreatedAt: now}
	}
	require.NoError(t, store.CreateRefreshToken(ctx, token(1)))

	t.Run("one unused refresh token per session", func(t *testing.T) {
		assertViolates(t, store.CreateRefreshToken(ctx, token(2)), "refresh_tokens_one_unused_idx")
	})
	t.Run("no session in an organization the user is not in", func(t *testing.T) {
		err := store.CreateSession(ctx, queries.CreateSessionParams{ID: domain.SessionID(uuid.New()), OrgID: otherOrg, UserID: user, CreatedAt: now, ExpiresAt: now.Add(time.Hour)})
		assertViolates(t, err, "sessions_org_id_user_id_fkey")
	})
	t.Run("email ignores case", func(t *testing.T) {
		n, err := store.CreateUser(ctx, queries.CreateUserParams{ID: domain.UserID(uuid.New()), Email: "SARI@renovasirapi.id", PasswordHash: "x", DisplayName: "Sari", CreatedAt: now})
		require.NoError(t, err)
		assert.Zero(t, n)
	})
	t.Run("an organization with members cannot be deleted", func(t *testing.T) {
		_, err := pool.Exec(ctx, "DELETE FROM organizations WHERE id = $1", org)
		assertViolates(t, err, "memberships_org_id_fkey")
	})
	t.Run("removing a member ends their sessions", func(t *testing.T) {
		_, err := pool.Exec(ctx, "DELETE FROM memberships WHERE org_id = $1 AND user_id = $2", org, user)
		require.NoError(t, err)
		var left int
		require.NoError(t, pool.QueryRow(ctx, "SELECT (SELECT count(*) FROM sessions) + (SELECT count(*) FROM refresh_tokens)").Scan(&left))
		assert.Zero(t, left)
	})
	t.Run("a lead is lost at most once", func(t *testing.T) {
		source, lead := uuid.New(), uuid.New()
		_, err := pool.Exec(ctx, "INSERT INTO sources (org_id, id, name, kind) VALUES ($1, $2, 'WhatsApp', 'whatsapp')", org, source)
		require.NoError(t, err)
		_, err = pool.Exec(ctx, `INSERT INTO leads (org_id, id, source_id, contact_name, current_stage, created_at, closed_at)
			VALUES ($1, $2, $3, 'Budi', 'lost', $4, $4)`, org, lead, source, now)
		require.NoError(t, err)
		lose := func() error {
			_, err := pool.Exec(ctx, `INSERT INTO lead_events (org_id, lead_id, stage_from, stage_to, occurred_at, actor_kind, actor_id)
				VALUES ($1, $2, 'new', 'lost', $3, 'user', $4)`, org, lead, now, user)
			return err
		}
		require.NoError(t, lose())
		assertViolates(t, lose(), "lead_events_lost_idx")
	})
}

// Invites from before the column get their sender from the audit log.
func TestPostgresInvitedByOfEarlierInvites(t *testing.T) {
	pool := testdb.New(t)
	ctx := t.Context()
	file, err := os.ReadFile("../../db/migrations/00009_invited_by.sql")
	require.NoError(t, err)
	up, down, found := strings.Cut(string(file), "-- +goose Down")
	require.True(t, found)

	_, err = pool.Exec(ctx, down)
	require.NoError(t, err)
	// The later entry is of someone else, who only revoked and restored it.
	_, err = pool.Exec(ctx, `
		INSERT INTO organizations (id, name, slug) VALUES ('0197a1c0-0000-7000-8000-000000000001', 'Renovasi Rapi', 'renovasi-rapi');
		INSERT INTO users (id, email, password_hash, display_name) VALUES
			('0197a1c0-0000-7000-8000-00000000000a', 'sari@renovasirapi.id', 'x', 'Sari'),
			('0197a1c0-0000-7000-8000-00000000000b', 'budi@renovasirapi.id', 'x', 'Budi');
		INSERT INTO invites (org_id, id, email, role, token_hash, expires_at) VALUES
			('0197a1c0-0000-7000-8000-000000000001', '0197a1c0-0000-7000-8000-0000000000c1', 'dewi@renovasirapi.id', 'viewer', sha256('1'), now());
		INSERT INTO audit_log (org_id, actor_user_id, action, entity, entity_id, created_at) VALUES
			('0197a1c0-0000-7000-8000-000000000001', '0197a1c0-0000-7000-8000-00000000000a', 'invite.created', 'invite', '0197a1c0-0000-7000-8000-0000000000c1', now()),
			('0197a1c0-0000-7000-8000-000000000001', '0197a1c0-0000-7000-8000-00000000000b', 'invite.restored', 'invite', '0197a1c0-0000-7000-8000-0000000000c1', now())`)
	require.NoError(t, err)

	_, err = pool.Exec(ctx, up)
	require.NoError(t, err)
	var sender string
	require.NoError(t, pool.QueryRow(ctx, "SELECT u.display_name FROM invites i JOIN users u ON u.id = i.invited_by").Scan(&sender))
	assert.Equal(t, "Sari", sender)
}

func assertViolates(t *testing.T, err error, constraint string) {
	t.Helper()
	var pgErr *pgconn.PgError
	require.ErrorAs(t, err, &pgErr)
	assert.Equal(t, constraint, pgErr.ConstraintName)
}

func TestPostgresCheckMigrations(t *testing.T) {
	t.Parallel()
	pool := testdb.New(t)
	store := repo.NewStore(pool)
	latest := db.LatestMigration()
	require.Positive(t, latest)
	require.NoError(t, store.CheckMigrations(t.Context(), latest))
	assert.NoError(t, store.CheckMigrations(t.Context(), latest-1), "the previous version of the API still starts")
	assert.ErrorContains(t, store.CheckMigrations(t.Context(), latest+1), "run make migrate first")

	_, err := pool.Exec(t.Context(), "DROP TABLE goose_db_version")
	require.NoError(t, err)
	assert.ErrorContains(t, store.CheckMigrations(t.Context(), latest), "the database is at migration 0")
}
