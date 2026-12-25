//go:build integration

package handler

import (
	"net/http"
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
)

// What a viewer may change. It is not about the organization, and the end of the test
// tries it.
var viewerChanges = []string{"SwitchOrganization"}

// Reading that a viewer is refused.
var hiddenFromViewers = []string{
	"ListMembers", "ListInvites", "ListAuditLog", "ListApiKeys", "GetImport", "GetImportTemplate",
}

// The password of the demo is public, so one viewer account belongs to everybody at
// once. This calls every operation in openapi.yaml as one visitor and checks that
// nothing is different for the next. A new operation is tried without being listed.
func TestPostgresNobodyCanSpoilASharedViewer(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := tenant{signIn: a.register(ownerEmail, "Renovasi Rapi"), slug: "renovasi-rapi"}
	owner.id = a.texts("SELECT id::text FROM organizations WHERE slug = $1", owner.slug)[0]
	a.newSource(owner.access, "Website")

	const demo = "akuntan@renovasi.example"
	a.addMember(ownerEmail, demo, "viewer")
	_, err := a.pool.Exec(t.Context(), "DELETE FROM memberships USING users u WHERE u.id = user_id AND u.email = $1 AND role = 'owner'", demo)
	require.NoError(t, err)
	visitor, other := a.signedIn(a.login(demo, testPassword)), a.signedIn(a.login(demo, testPassword))
	before := a.must(http.StatusOK, a.get("/api/v1/me", other.access))
	unharmed := func(t *testing.T) {
		t.Helper()
		assert.Equal(t, before, a.must(http.StatusOK, a.get("/api/v1/me", other.access)))
	}

	spec, err := oapi.GetSpec()
	require.NoError(t, err)
	access := middleware.RouteAccess(spec)
	for path, item := range spec.Paths.Map() {
		for method, op := range item.Operations() {
			kind := access[method+" "+path]
			if kind == middleware.Public || kind == middleware.Optional || slices.Contains(viewerChanges, op.OperationID) {
				continue
			}
			requests := requestsFor(op.OperationID)
			if len(requests) == 0 {
				requests[op.OperationID] = func(fixtures) tenantRequest { return tenantRequest{} }
			}
			for name, newRequest := range requests {
				t.Run(name, func(t *testing.T) {
					request := newRequest(a.newFixtures(owner))
					request.key = "" // a visitor has no API key
					rows := a.tenantRows(owner.id)
					rec := a.send(method, path, request, visitor.access)
					changed := slices.DeleteFunc(a.tenantRows(owner.id), func(row string) bool { return slices.Contains(rows, row) })

					switch {
					case kind == middleware.ByAPIKey:
						assert.Equal(t, http.StatusUnauthorized, rec.Code)
					case method != http.MethodGet || slices.Contains(hiddenFromViewers, op.OperationID):
						assert.Equal(t, http.StatusForbidden, rec.Code, rec.Body)
					default:
						assert.Equal(t, http.StatusOK, rec.Code, rec.Body)
					}
					if op.OperationID == "ExportLeads" {
						require.Len(t, changed, 1)
						assert.Contains(t, changed[0], "leads.exported", "only the owner sees this")
						changed = nil
					}
					assert.Empty(t, changed)
					assert.GreaterOrEqual(t, len(a.tenantRows(owner.id)), len(rows), "nothing was deleted")
					unharmed(t)
				})
			}
		}
	}

	// What is left is about the visitor's own session.
	organization := map[string]string{"organization_id": owner.id}
	rec := a.do(http.MethodPost, switchPath, organization, withAccess(visitor.access), withRefresh(visitor.refresh))
	assert.Equal(t, http.StatusUnprocessableEntity, rec.Code, "there is no other organization")
	unharmed(t)
	next := a.signedIn(a.refresh(visitor.refresh))
	assert.Equal(t, http.StatusUnauthorized, a.refresh(visitor.refresh).Code, "a token that was used ends the session")
	assert.Equal(t, http.StatusUnauthorized, a.get("/api/v1/me", next.access).Code)
	unharmed(t)
	third := a.signedIn(a.login(demo, testPassword))
	a.must(http.StatusNoContent, a.do(http.MethodPost, "/api/v1/auth/logout", nil, withRefresh(third.refresh)))
	unharmed(t)
	a.signedIn(a.refresh(other.refresh))
}
