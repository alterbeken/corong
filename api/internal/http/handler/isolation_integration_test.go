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

// Valid bodies for tenant operations that take one. A new operation with a body
// fails the test until it has an entry.
var tenantBodies = map[string]any{
	"UpdateOrganization": map[string]string{"name": "Nama Baru", "timezone": "Asia/Jayapura"},
}

// TestPostgresTenantIsolation signs in to one organization and calls every
// operation in openapi.yaml with IDs that belong to another one.
func TestPostgresTenantIsolation(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	mine := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.register("budi@biliar88.id", "Biliar 88")

	var otherOrg, otherUser string
	require.NoError(t, a.pool.QueryRow(t.Context(), `
		SELECT m.org_id::text, m.user_id::text FROM memberships m
		JOIN users u ON u.id = m.user_id WHERE u.email = 'budi@biliar88.id'`).Scan(&otherOrg, &otherUser))

	// What would give the other organization away in a response.
	secrets := []string{otherOrg, otherUser, "budi@biliar88.id", "Biliar 88", "biliar-88"}
	// The other organization's ID for each path parameter name.
	pathIDs := map[string]string{}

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

				body, hasBody := tenantBodies[op.OperationID]
				require.Equal(t, op.RequestBody != nil, hasBody, "tenantBodies needs an entry exactly when the operation takes a body")
				url, foreign := fillPath(t, path, item, op, pathIDs)

				anonymous := a.do(method, url, body)
				assert.Equal(t, http.StatusUnauthorized, anonymous.Code, "without a token")

				before := a.tenantRows(otherOrg)
				rec := a.do(method, url+"?org_id="+otherOrg, body, withAccess(mine.access),
					func(r *http.Request) { r.Header.Set("X-Org-Id", otherOrg) })

				if foreign {
					assert.Equal(t, http.StatusNotFound, rec.Code, "an ID from another organization must look like it does not exist")
				} else {
					assert.Less(t, rec.Code, 300, "the call has to work, or it proves nothing: %s", rec.Body)
				}
				for _, secret := range secrets {
					assert.NotContains(t, rec.Body.String(), secret)
				}
				assert.Equal(t, before, a.tenantRows(otherOrg), "rows of the other organization changed")
			})
		}
	}
}

func fillPath(t *testing.T, path string, item *openapi3.PathItem, op *openapi3.Operation, ids map[string]string) (url string, foreign bool) {
	t.Helper()
	for _, p := range slices.Concat(item.Parameters, op.Parameters) {
		if p.Value.In != openapi3.ParameterInPath {
			continue
		}
		id, ok := ids[p.Value.Name]
		require.True(t, ok, "add an ID owned by the other organization for path parameter %q", p.Value.Name)
		path = strings.ReplaceAll(path, "{"+p.Value.Name+"}", id)
		foreign = true
	}
	return path, foreign
}

// tenantRows returns every row that belongs to an organization, from every
// table with an org_id column. New tables are included without any change here.
func (a *testAPI) tenantRows(orgID string) []string {
	a.t.Helper()
	ctx := a.t.Context()
	rows, err := a.pool.Query(ctx, `
		SELECT c.table_name FROM information_schema.columns c
		JOIN information_schema.tables t USING (table_schema, table_name)
		WHERE c.table_schema = 'public' AND c.column_name = 'org_id' AND t.table_type = 'BASE TABLE'
		ORDER BY c.table_name`)
	require.NoError(a.t, err)
	tables, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(a.t, err)
	require.Contains(a.t, tables, "memberships")

	selects := []string{"SELECT 'organizations ' || t::text FROM organizations t WHERE id = $1"}
	for _, table := range tables {
		selects = append(selects, fmt.Sprintf("SELECT '%s ' || t::text FROM %s t WHERE org_id = $1", table, pgx.Identifier{table}.Sanitize()))
	}
	rows, err = a.pool.Query(ctx, strings.Join(selects, " UNION ALL ")+" ORDER BY 1", orgID)
	require.NoError(a.t, err)
	found, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(a.t, err)
	require.NotEmpty(a.t, found)
	return found
}
