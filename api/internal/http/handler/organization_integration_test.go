//go:build integration

package handler

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const orgPath = "/api/v1/org"

// addMember puts an existing user into another user's organization and signs
// them in there. Invites arrive in a later phase.
func (a *testAPI) addMember(ownerEmail, email, role string) signIn {
	a.t.Helper()
	a.register(email, "Usaha "+email)
	_, err := a.pool.Exec(a.t.Context(), `
		INSERT INTO memberships (org_id, user_id, role, created_at)
		SELECT m.org_id, u.id, $3, '2020-01-01'
		FROM memberships m JOIN users o ON o.id = m.user_id, users u
		WHERE o.email = $1 AND u.email = $2`, ownerEmail, email, role)
	require.NoError(a.t, err)
	return a.signedIn(a.login(email, testPassword))
}

func TestPostgresOrganizationRoles(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	const owner = "sari@renovasirapi.id"
	a.register(owner, "Renovasi Rapi")

	tests := []struct {
		role                  string
		read, update, members int
	}{
		{"owner", http.StatusOK, http.StatusOK, http.StatusOK},
		{"admin", http.StatusOK, http.StatusOK, http.StatusOK},
		{"viewer", http.StatusOK, http.StatusForbidden, http.StatusForbidden},
	}
	for _, tt := range tests {
		t.Run(tt.role, func(t *testing.T) {
			s := a.addMember(owner, tt.role+"@renovasirapi.id", tt.role)
			before := a.count("SELECT count(*) FROM organizations WHERE name = $1", "Diubah "+tt.role)
			require.Zero(t, before)

			assert.Equal(t, tt.read, a.get(orgPath, s.access).Code)
			assert.Equal(t, tt.members, a.get(orgPath+"/members", s.access).Code)
			rec := a.do(http.MethodPatch, orgPath, map[string]string{"name": "Diubah " + tt.role}, withAccess(s.access))
			assert.Equal(t, tt.update, rec.Code)

			changed := a.count("SELECT count(*) FROM organizations WHERE name = $1", "Diubah "+tt.role)
			assert.Equal(t, tt.update == http.StatusOK, changed == 1)
		})
	}
}

func TestPostgresOrganizationUpdate(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	patch := func(body map[string]string) (int, map[string]any) {
		rec := a.do(http.MethodPatch, orgPath, body, withAccess(s.access))
		return rec.Code, decode(t, rec)
	}

	status, org := patch(map[string]string{"timezone": "Asia/Makassar"})
	require.Equal(t, http.StatusOK, status)
	assert.Equal(t, "Asia/Makassar", org["timezone"])
	assert.Equal(t, "Renovasi Rapi", org["name"], "fields left out stay as they are")

	for _, tt := range []struct{ field, value, code string }{
		{"timezone", "Asia/Bandung", "unknown_timezone"},
		{"timezone", "Local", "unknown_timezone"},
		{"timezone", "US/Pacific", "unknown_timezone"},
		{"timezone", "localtime", "unknown_timezone"},
		{"timezone", "posixrules", "unknown_timezone"},
		{"timezone", "Factory", "unknown_timezone"},
		{"timezone", "../../etc/passwd", "unknown_timezone"},
		{"timezone", "", "required"},
		{"name", "", "required"},
	} {
		t.Run(tt.field+" "+tt.value, func(t *testing.T) {
			status, problem := patch(map[string]string{tt.field: tt.value})
			require.Equal(t, http.StatusUnprocessableEntity, status)
			field := problem["errors"].([]any)[0].(map[string]any)
			assert.Equal(t, tt.field, field["field"])
			assert.Equal(t, tt.code, field["code"])
		})
	}
}

func TestPostgresMembers(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.addMember("sari@renovasirapi.id", "budi@renovasirapi.id", "viewer")

	items := decode(t, a.get(orgPath+"/members", owner.access))["items"].([]any)
	require.Len(t, items, 2)
	var roles []string
	for _, item := range items {
		roles = append(roles, item.(map[string]any)["role"].(string))
	}
	assert.Equal(t, []string{"viewer", "owner"}, roles, "ordered by join date")
}
