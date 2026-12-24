//go:build integration

package seed

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/testdb"
)

func TestPostgresRun(t *testing.T) {
	pool := testdb.New(t)
	opts := Options{Seed: 1, Leads: 12_000, Until: until, Secret: []byte(strings.Repeat("d", 32)), Password: "kopi tubruk pagi"} //nolint:gosec // throwaway database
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
