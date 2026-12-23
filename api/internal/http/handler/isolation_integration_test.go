//go:build integration

package handler

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/http/oapi"
)

// Operations that work without signing in. Everything else is treated as tenant
// data, so making an endpoint public means adding it here on purpose. The
// embedded spec has the operation IDs with a capital first letter.
var publicOperations = []string{"GetHealthz", "GetReadyz", "Register", "Login", "Refresh", "Logout"}

// Valid bodies for tenant operations that take one, given the caller's own
// organization. A new operation with a body fails the test until it is here.
var tenantBodies = map[string]func(own tenant) any{
	"UpdateOrganization": func(own tenant) any {
		return map[string]string{"name": "Nama Baru " + own.slug, "timezone": "Asia/Jayapura"}
	},
}

type tenant struct {
	id, slug string
	access   string
}

// TestPostgresTenantIsolation has one person who belongs to two organizations
// call every operation in openapi.yaml, once from each. A query that lost its
// org_id filter gives both calls the same row, so whichever row Postgres picks,
// it is the wrong one for one of them.
func TestPostgresTenantIsolation(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	tenants := twoTenants(a)

	spec, err := oapi.GetSpec()
	require.NoError(t, err)

	for path, item := range spec.Paths.Map() {
		for method, op := range item.Operations() {
			t.Run(op.OperationID, func(t *testing.T) {
				public := op.Security != nil && len(*op.Security) == 0
				require.Equal(t, slices.Contains(publicOperations, op.OperationID), public,
					"publicOperations and the security setting in openapi.yaml disagree")
				if public {
					return
				}
				requireNoIDParameters(t, item, op)
				newBody, hasBody := tenantBodies[op.OperationID]
				require.Equal(t, op.RequestBody != nil, hasBody, "tenantBodies needs an entry exactly when the operation takes a body")

				for i, own := range tenants {
					other := tenants[1-i]
					t.Run("as "+own.slug, func(t *testing.T) {
						var body any
						if hasBody {
							body = newBody(own)
						}
						anonymous := a.do(method, path, body)
						assert.Equal(t, http.StatusUnauthorized, anonymous.Code, "without a token")

						secrets := a.tenantSecrets(other.id)
						before := a.tenantRows(other.id)
						rec := a.do(method, path+"?org_id="+other.id, body, withAccess(own.access),
							func(r *http.Request) { r.Header.Set("X-Org-Id", other.id) })

						assert.Less(t, rec.Code, 300, "the call has to work, or it proves nothing: %s", rec.Body)
						for _, secret := range secrets {
							assert.NotContains(t, rec.Body.String(), secret)
						}
						assert.Equal(t, before, a.tenantRows(other.id), "rows of the other organization changed")
					})
				}
			})
		}
	}
}

// Nothing takes an ID yet. The first operation that does needs its own case
// here: the other organization's ID has to give a 404, and the same ID has to
// work for that organization, or the 404 proves nothing.
func requireNoIDParameters(t *testing.T, item *openapi3.PathItem, op *openapi3.Operation) {
	t.Helper()
	for _, p := range slices.Concat(item.Parameters, op.Parameters) {
		isID := p.Value.In == openapi3.ParameterInPath || strings.HasSuffix(p.Value.Name, "_id")
		require.False(t, isID, "add a case for IDs of another organization in %q", p.Value.Name)
	}
}

// twoTenants signs Sari in to two organizations. Each also has a member the
// other one does not know, and no value appears in both.
func twoTenants(a *testAPI) []tenant {
	a.t.Helper()
	ctx := a.t.Context()
	first := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	budi := registration("budi@biliar88.id", "Biliar 88")
	budi["display_name"] = "Budi Santoso"
	a.signedIn(a.do(http.MethodPost, "/api/v1/auth/register", budi))

	_, err := a.pool.Exec(ctx, `
		WITH dewi AS (
			INSERT INTO users (email, password_hash, display_name)
			VALUES ('dewi@renovasirapi.id', 'x', 'Dewi Lestari') RETURNING id
		)
		INSERT INTO memberships (org_id, user_id, role)
		SELECT o.id, dewi.id, 'viewer' FROM organizations o, dewi WHERE o.slug = 'renovasi-rapi'`)
	require.NoError(a.t, err)
	// Dated before her own organization, so the next login opens this one.
	_, err = a.pool.Exec(ctx, `
		INSERT INTO memberships (org_id, user_id, role, created_at)
		SELECT o.id, u.id, 'admin', '2020-01-01' FROM organizations o, users u
		WHERE o.slug = 'biliar-88' AND u.email = 'sari@renovasirapi.id'`)
	require.NoError(a.t, err)
	second := a.signedIn(a.login("sari@renovasirapi.id", testPassword))

	tenants := []tenant{{slug: "renovasi-rapi", access: first.access}, {slug: "biliar-88", access: second.access}}
	for i := range tenants {
		require.NoError(a.t, a.pool.QueryRow(ctx,
			"SELECT id::text FROM organizations WHERE slug = $1", tenants[i].slug).Scan(&tenants[i].id))
	}
	return tenants
}

// Members of $1 and of no other organization.
const privateMembers = `
	SELECT u.* FROM users u JOIN memberships m ON m.user_id = u.id
	WHERE m.org_id = $1 AND NOT EXISTS (
		SELECT 1 FROM memberships x WHERE x.user_id = u.id AND x.org_id <> $1)`

// tenantSecrets lists the values that would give an organization away.
func (a *testAPI) tenantSecrets(orgID string) []string {
	a.t.Helper()
	secrets := a.texts(`
		WITH p AS (`+privateMembers+`)
		SELECT v FROM organizations, LATERAL (VALUES (id::text), (slug), (name)) t(v) WHERE id = $1
		UNION ALL SELECT v FROM p, LATERAL (VALUES (id::text), (email::text), (display_name)) t(v)
		UNION ALL SELECT id::text FROM sessions WHERE org_id = $1`, orgID)
	require.GreaterOrEqual(a.t, len(secrets), 7)
	return secrets
}

// tenantRows returns every row that belongs to an organization. Tables with an
// org_id column are found by themselves. Users and refresh tokens have none and
// are reached through their joins.
func (a *testAPI) tenantRows(orgID string) []string {
	a.t.Helper()
	tables := a.texts(`
		SELECT c.table_name::text FROM information_schema.columns c
		JOIN information_schema.tables t USING (table_schema, table_name)
		WHERE c.table_schema = 'public' AND c.column_name = 'org_id' AND t.table_type = 'BASE TABLE'`)
	require.Contains(a.t, tables, "memberships")

	selects := []string{
		"SELECT 'organizations ' || t::text FROM organizations t WHERE id = $1",
		"SELECT 'users ' || t::text FROM (" + privateMembers + ") t",
		"SELECT 'refresh_tokens ' || t::text FROM refresh_tokens t JOIN sessions s ON s.id = t.session_id WHERE s.org_id = $1",
	}
	for _, table := range tables {
		selects = append(selects, fmt.Sprintf("SELECT '%s ' || t::text FROM %s t WHERE org_id = $1", table, pgx.Identifier{table}.Sanitize()))
	}
	return a.texts(strings.Join(selects, " UNION ALL ")+" ORDER BY 1", orgID)
}

func (a *testAPI) texts(sql string, args ...any) []string {
	a.t.Helper()
	rows, err := a.pool.Query(a.t.Context(), sql, args...)
	require.NoError(a.t, err)
	found, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(a.t, err)
	require.NotEmpty(a.t, found)
	return found
}
