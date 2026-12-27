//go:build integration

package handler

import (
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/http/oapi"
)

// Operations that work without signing in. Everything else is treated as tenant
// data, so making an endpoint public means adding it here on purpose. The
// embedded spec has the operation IDs with a capital first letter.
var publicOperations = []string{"GetHealthz", "GetReadyz", "Register", "Login", "Refresh", "Logout", "AcceptInvite"}

// Operations about the person and all their organizations. Their own tests are
// TestPostgresSwitchOrganization and TestPostgresMyOrganizations.
var personalOperations = []string{"SwitchOrganization", "ListMyOrganizations"}

// tenantRequest is a valid call of one operation. IDs in it belong to the
// caller's own organization.
type tenantRequest struct {
	path  map[string]string
	query map[string]string
	body  any
	// Set for the operations that take an API key instead of an access token.
	key string
	// The answer when an ID belongs to another organization. If that is a 200, no
	// lead may be in it, and leads says how many there are.
	foreign int
	// The answer for an ID in the body, if it is another one than for the path.
	foreignBody int
	leads       func(answer map[string]any) float64
	// The answer is a CSV file instead, with a line for each lead. The audit log of
	// the caller says so, even if there are none.
	lines bool
}

func (r tenantRequest) leadsIn(t *testing.T, rec *httptest.ResponseRecorder) float64 {
	t.Helper()
	if r.lines {
		return float64(len(csvRows(t, rec)) - 1)
	}
	return r.leads(decode(t, rec))
}

// tenantRequests has every tenant operation that takes an ID, a body or an API
// key. The test reads from openapi.yaml which inputs are IDs, and fails for an
// operation that is missing here or does not fill in one of them. An operation
// with more than one query has an entry for each, with a word after its name.
var tenantRequests = map[string]func(own fixtures) tenantRequest{
	"UpdateOrganization": func(own fixtures) tenantRequest {
		return tenantRequest{body: map[string]any{"name": "Nama Baru " + own.slug, "timezone": "Asia/Jayapura"}}
	},
	"CreateSource": func(fixtures) tenantRequest {
		return tenantRequest{body: map[string]any{"name": "Sumber " + uuid.NewString(), "kind": "ads"}}
	},
	"UpdateSource": func(own fixtures) tenantRequest {
		return tenantRequest{
			path: map[string]string{"source_id": own.source}, foreign: http.StatusNotFound,
			body: map[string]any{"name": "Sumber " + uuid.NewString()},
		}
	},
	"CreatePartner": func(fixtures) tenantRequest {
		return tenantRequest{body: map[string]any{"name": "Mitra " + uuid.NewString()}}
	},
	"UpdatePartner": func(own fixtures) tenantRequest {
		return tenantRequest{
			path: map[string]string{"partner_id": own.partner}, foreign: http.StatusNotFound,
			body: map[string]any{"active": false},
		}
	},
	// A filter that matches nothing is an empty page, not an error.
	"ListLeads": func(own fixtures) tenantRequest {
		return tenantRequest{
			query: map[string]string{"source_id": own.source, "partner_id": own.partner, "import_id": own.imported}, foreign: http.StatusOK,
			leads: func(answer map[string]any) float64 { return float64(len(answer["items"].([]any))) },
		}
	},
	"ListLeads oldest": func(own fixtures) tenantRequest {
		return tenantRequest{
			query:   map[string]string{"source_id": own.source, "partner_id": own.partner, "import_id": own.imported, "sort": "created_at"},
			foreign: http.StatusOK,
			leads:   func(answer map[string]any) float64 { return float64(len(answer["items"].([]any))) },
		}
	},
	"ListLeads waiting": func(own fixtures) tenantRequest {
		return tenantRequest{
			query:   map[string]string{"source_id": own.source, "partner_id": own.partner, "import_id": own.imported, "sort": "waiting"},
			foreign: http.StatusOK,
			leads:   func(answer map[string]any) float64 { return float64(len(answer["items"].([]any))) },
		}
	},
	"ListLeadsToContact": func(own fixtures) tenantRequest {
		return tenantRequest{
			query: map[string]string{"source_id": own.source, "partner_id": own.partner}, foreign: http.StatusOK,
			leads: func(answer map[string]any) float64 { return float64(len(answer["items"].([]any))) },
		}
	},
	"CountLeadsToContact": func(own fixtures) tenantRequest {
		return tenantRequest{
			query: map[string]string{"source_id": own.source, "partner_id": own.partner}, foreign: http.StatusOK,
			leads: func(answer map[string]any) float64 { return answer["due"].(float64) + answer["new_over_30"].(float64) },
		}
	},
	"SetFollowUp": func(own fixtures) tenantRequest {
		return tenantRequest{
			path: map[string]string{"lead_id": own.lead}, foreign: http.StatusNotFound, body: map[string]any{"follow_up_on": "2026-03-09"},
		}
	},
	"AddLeadNote": func(own fixtures) tenantRequest {
		return tenantRequest{
			path: map[string]string{"lead_id": own.lead}, foreign: http.StatusNotFound, body: map[string]any{"text": "Catatan baru " + own.slug},
		}
	},
	"DeleteLeadNote": func(own fixtures) tenantRequest {
		return tenantRequest{path: map[string]string{"lead_id": own.lead, "note_id": own.note}, foreign: http.StatusNotFound}
	},
	"DeleteImportedLeads": func(own fixtures) tenantRequest {
		return tenantRequest{path: map[string]string{"import_id": own.imported}, foreign: http.StatusNotFound}
	},
	"ExportLeads": func(own fixtures) tenantRequest {
		return tenantRequest{
			query: map[string]string{"source_id": own.source, "partner_id": own.partner, "import_id": own.imported}, foreign: http.StatusOK,
			lines: true,
		}
	},
	"CreateLead": func(own fixtures) tenantRequest {
		return tenantRequest{foreign: http.StatusUnprocessableEntity, body: map[string]any{
			"contact_name": "Prospek baru " + own.slug, "source_id": own.source, "partner_id": own.partner, "contact_phone": "0812-3456-7890",
		}}
	},
	"GetLead": func(own fixtures) tenantRequest {
		return tenantRequest{path: map[string]string{"lead_id": own.lead}, foreign: http.StatusNotFound}
	},
	"DeleteLead": func(own fixtures) tenantRequest {
		return tenantRequest{path: map[string]string{"lead_id": own.lead}, foreign: http.StatusNotFound}
	},
	"MoveLead": func(own fixtures) tenantRequest {
		return tenantRequest{
			path: map[string]string{"lead_id": own.lead}, foreign: http.StatusNotFound,
			body: map[string]any{"stage": "won", "value_idr": 1_275_000},
		}
	},
	"UpdateLead": func(own fixtures) tenantRequest {
		return tenantRequest{
			path: map[string]string{"lead_id": own.lead}, foreign: http.StatusNotFound, foreignBody: http.StatusUnprocessableEntity,
			body: map[string]any{"contact_name": "Nama Baru " + own.slug, "source_id": own.source, "partner_id": own.partner, "contact_phone": "0812-1111-2222"},
		}
	},
	"UndoMove": func(own fixtures) tenantRequest {
		return tenantRequest{path: map[string]string{"lead_id": own.lead, "event_id": own.moved}, foreign: http.StatusNotFound}
	},
	"UpdateMember": func(own fixtures) tenantRequest {
		return tenantRequest{
			path: map[string]string{"member_id": own.member}, foreign: http.StatusNotFound,
			body: map[string]any{"role": "admin"},
		}
	},
	"RemoveMember": func(own fixtures) tenantRequest {
		return tenantRequest{path: map[string]string{"member_id": own.member}, foreign: http.StatusNotFound}
	},
	"CreateInvite": func(fixtures) tenantRequest {
		return tenantRequest{body: map[string]any{"email": uuid.NewString() + "@renovasirapi.id", "role": "viewer"}}
	},
	"RevokeInvite": func(own fixtures) tenantRequest {
		return tenantRequest{path: map[string]string{"invite_id": own.invite}, foreign: http.StatusNotFound}
	},
	"CreateApiKey": func(fixtures) tenantRequest {
		return tenantRequest{body: map[string]any{"name": "Kunci baru"}}
	},
	"RevokeApiKey": func(own fixtures) tenantRequest {
		return tenantRequest{path: map[string]string{"api_key_id": own.key.id}, foreign: http.StatusNotFound}
	},
	// Names instead of IDs: both organizations have a source called Website.
	"IngestLeads": func(own fixtures) tenantRequest {
		return tenantRequest{key: own.key.key, body: map[string]any{"leads": []map[string]any{
			{"contact_name": "Prospek dari situs " + own.slug, "source": "Website", "external_id": "SAMA-1"},
		}}}
	},
	"CreateImport": func(fixtures) tenantRequest {
		return tenantRequest{body: csvFile{"prospek.csv", "created_at,contact_name,source,external_id\n2026-01-05,Prospek impor " + uuid.NewString() + ",Website,\n"}}
	},
	"GetImport": func(own fixtures) tenantRequest {
		return tenantRequest{path: map[string]string{"import_id": own.imported}, foreign: http.StatusNotFound}
	},
	"GetOverview": func(own fixtures) tenantRequest {
		return reportRequest(own, func(current map[string]any) float64 { return current["leads"].(float64) })
	},
	"GetLostReasons": func(own fixtures) tenantRequest {
		request := reportRequest(own, nil)
		request.leads = func(answer map[string]any) float64 { return answer["lost"].(float64) }
		return request
	},
	"GetFunnel": func(own fixtures) tenantRequest {
		return reportRequest(own, total("stages", "reached"))
	},
	"GetTimeseries": func(own fixtures) tenantRequest {
		return reportRequest(own, total("buckets", "value"), "granularity", "day", "metric", "leads")
	},
	"GetTimeseries median": func(own fixtures) tenantRequest {
		return reportRequest(own, bucketsWithValue, "granularity", "day", "metric", "median_seconds_to_contact")
	},
	"GetBreakdown": func(own fixtures) tenantRequest {
		return reportRequest(own, total("items", "leads"), "by", "source")
	},
	"GetBreakdown partner": func(own fixtures) tenantRequest {
		return reportRequest(own, total("items", "leads"), "by", "partner")
	},
	"GetResponseTime": func(own fixtures) tenantRequest {
		return reportRequest(own, func(current map[string]any) float64 { return current["leads"].(float64) })
	},
	"GetHeatmap": func(own fixtures) tenantRequest {
		return reportRequest(own, total("cells", "leads"))
	},
	"GetCohorts": func(own fixtures) tenantRequest {
		return reportRequest(own, total("cohorts", "leads"))
	},
}

// reportRequest filters a report by both IDs, over a period that has the leads
// of every fixture.
func reportRequest(own fixtures, leads func(current map[string]any) float64, params ...string) tenantRequest {
	query := map[string]string{"source_id": own.source, "partner_id": own.partner, "from": "2026-01-01", "to": "2026-03-31"}
	for i := 0; i < len(params); i += 2 {
		query[params[i]] = params[i+1]
	}
	return tenantRequest{query: query, foreign: http.StatusOK, leads: func(answer map[string]any) float64 {
		return leads(answer["current"].(map[string]any))
	}}
}

// total adds up one field of every item in a list.
func total(list, field string) func(map[string]any) float64 {
	return func(current map[string]any) float64 {
		sum := 0.0
		for _, item := range current[list].([]any) {
			sum += item.(map[string]any)[field].(float64)
		}
		return sum
	}
}

func bucketsWithValue(current map[string]any) float64 {
	found := 0.0
	for _, bucket := range current["buckets"].([]any) {
		if bucket.(map[string]any)["value"] != nil {
			found++
		}
	}
	return found
}

type tenant struct {
	signIn
	id, slug string
}

// fixtures are fresh rows of one organization. Some operations use them up.
type fixtures struct {
	tenant
	source, partner, lead, moved, note, imported, member, invite string
	key                                                          apiKey
}

func (a *testAPI) newFixtures(own tenant) fixtures {
	a.t.Helper()
	mark := own.slug + " " + uuid.NewString()
	// Every call makes a key, and an organization can only have so many.
	_, err := a.pool.Exec(a.t.Context(), "UPDATE api_keys SET revoked_at = now() WHERE org_id = $1 AND revoked_at IS NULL", own.id)
	require.NoError(a.t, err)
	f := fixtures{tenant: own, source: a.newSource(own.access, "Sumber "+mark), partner: a.newPartner(own.access, "Mitra "+mark)}
	f.lead = a.newLead(own.access, f.source, map[string]any{
		"contact_name": "Prospek " + mark, "partner_id": f.partner, "external_id": mark, "contact_phone": "0812-3456-7890",
	})
	// Contacted, or reports about the time to contact would have nothing to show.
	a.must(http.StatusCreated, a.post(leadsPath+"/"+f.lead+"/events", own.access, map[string]any{"stage": "contacted"}))
	f.moved = a.texts("SELECT id::text FROM lead_events WHERE lead_id = $1 AND stage_to = 'contacted'", f.lead)[0]
	f.note = a.must(http.StatusCreated, a.post(leadsPath+"/"+f.lead+"/notes", own.access, map[string]any{"text": "Catatan " + mark}))["notes"].([]any)[0].(map[string]any)["id"].(string)
	a.must(http.StatusOK, a.do(http.MethodPut, leadsPath+"/"+f.lead+"/follow-up", map[string]any{"follow_up_on": "2026-03-02"}, withAccess(own.access)))
	// One that is lost, for the report about the reasons.
	lost := a.newLead(own.access, f.source, map[string]any{"contact_name": "Batal " + mark, "partner_id": f.partner})
	a.must(http.StatusCreated, a.post(leadsPath+"/"+lost+"/events", own.access, map[string]any{"stage": "lost", "was_contacted": false, "lost_reason": "price"}))
	f.key = a.newKey(own.access, false)
	report := a.must(http.StatusCreated, a.post(importsPath, own.access, csvFile{
		mark + ".csv", "created_at,contact_name,source,partner\n2026-01-05,Impor " + mark + ",Sumber " + mark + ",Mitra " + mark + "\n",
	}))
	f.imported = report["id"].(string)
	f.member = a.texts(`
		WITH person AS (INSERT INTO users (email, password_hash, display_name) VALUES ($2 || '@anggota.example', 'x', $3) RETURNING id)
		INSERT INTO memberships (org_id, user_id, role) SELECT $1, id, 'viewer' FROM person RETURNING user_id::text`,
		own.id, uuid.NewString(), "Anggota "+mark)[0]
	f.invite = a.must(http.StatusCreated, a.post(invitesPath, own.access, map[string]any{
		"email": uuid.NewString() + "@undangan.example", "role": "viewer",
	}))["id"].(string)
	return f
}

// TestPostgresTenantIsolation has one person who belongs to two organizations
// call every operation in openapi.yaml, once from each. A query that lost its
// org_id filter gives both calls the same row, so whichever row Postgres picks,
// it is the wrong one for one of them.
//
// For every ID an operation takes, it then sends the ID of the other
// organization, and last the same ID as that organization itself. Without that
// control, a request that is wrong for another reason would pass.
func TestPostgresTenantIsolation(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	tenants := twoTenants(a)
	for _, own := range tenants {
		a.newSource(own.access, "Website")
	}

	spec, err := oapi.GetSpec()
	require.NoError(t, err)

	for path, item := range spec.Paths.Map() {
		for method, op := range item.Operations() {
			t.Run(op.OperationID, func(t *testing.T) {
				// A token that is optional leaves the operation open to strangers.
				public := op.Security != nil && (len(*op.Security) == 0 || len((*op.Security)[0]) == 0)
				require.Equal(t, slices.Contains(publicOperations, op.OperationID), public,
					"publicOperations and the security setting in openapi.yaml disagree")
				if public || slices.Contains(personalOperations, op.OperationID) {
					return
				}
				requests := requestsFor(op.OperationID)
				ids := idInputs(item, op)
				if len(requests) == 0 {
					require.Empty(t, ids, "add this operation to tenantRequests")
					require.Nil(t, op.RequestBody, "add this operation to tenantRequests")
					requests[op.OperationID] = func(fixtures) tenantRequest { return tenantRequest{} }
				}

				for name, newRequest := range requests {
					t.Run(name, func(t *testing.T) { a.checkIsolation(t, tenants, method, path, ids, newRequest) })
				}
			})
		}
	}
}

// requestsFor finds the entries of one operation in tenantRequests.
func requestsFor(operation string) map[string]func(own fixtures) tenantRequest {
	found := map[string]func(own fixtures) tenantRequest{}
	for name, newRequest := range tenantRequests {
		if id, _, _ := strings.Cut(name, " "); id == operation {
			found[name] = newRequest
		}
	}
	return found
}

func (a *testAPI) checkIsolation(t *testing.T, tenants []tenant, method, path string, ids []idInput, newRequest func(own fixtures) tenantRequest) {
	t.Helper()
	for i, own := range tenants {
		other := tenants[1-i]
		t.Run("as "+own.slug, func(t *testing.T) {
			request := newRequest(a.newFixtures(own))
			anonymous := a.send(method, path, request, "")
			assert.Equal(t, http.StatusUnauthorized, anonymous.Code, "without a token")

			a.newFixtures(other)
			rec := a.sendAs(t, own, other, method, path, request)
			assert.Less(t, rec.Code, 300, "the call has to work, or it proves nothing: %s", rec.Body)
		})
		for _, id := range ids {
			t.Run(id.String()+" of "+other.slug, func(t *testing.T) {
				theirs := newRequest(a.newFixtures(other))
				mixed := id.replace(t, newRequest(a.newFixtures(own)), theirs)
				if id.in == "body" && mixed.foreignBody != 0 {
					mixed.foreign = mixed.foreignBody
				}

				ownBefore := a.tenantRows(own.id)
				rec := a.sendAs(t, own, other, method, path, mixed)
				require.Equal(t, mixed.foreign, rec.Code, rec.Body)
				ownAfter := a.tenantRows(own.id)
				if mixed.lines {
					added := slices.DeleteFunc(slices.Clone(ownAfter), func(row string) bool { return slices.Contains(ownBefore, row) })
					require.Len(t, added, 1)
					assert.Contains(t, added[0], "leads.exported")
					ownAfter = slices.DeleteFunc(ownAfter, func(row string) bool { return row == added[0] })
				}
				assert.Equal(t, ownBefore, ownAfter, "rows of the caller's organization changed")
				if mixed.foreign == http.StatusOK {
					assert.Zero(t, mixed.leadsIn(t, rec))
				}

				control := a.send(method, path, theirs, other.access)
				assert.Less(t, control.Code, 300, "the ID has to work for its own organization: %s", control.Body)
				if mixed.foreign == http.StatusOK {
					assert.Positive(t, mixed.leadsIn(t, control), "the ID has to match something for its own organization")
				}
			})
		}
	}
}

// sendAs makes the call as own while naming other wherever a careless handler
// might look, and checks that nothing of other is shown or changed.
func (a *testAPI) sendAs(t *testing.T, own, other tenant, method, path string, request tenantRequest) *httptest.ResponseRecorder {
	t.Helper()
	secrets := a.tenantSecrets(other.id)
	before := a.tenantRows(other.id)
	request.query = maps.Clone(request.query)
	if request.query == nil {
		request.query = map[string]string{}
	}
	request.query["org_id"] = other.id
	rec := a.send(method, path, request, own.access, func(r *http.Request) { r.Header.Set("X-Org-Id", other.id) })
	for _, secret := range secrets {
		assert.NotContains(t, rec.Body.String(), secret)
	}
	assert.Equal(t, before, a.tenantRows(other.id), "rows of the other organization changed")
	return rec
}

// send signs in with the access token, or with the API key if the operation
// takes one. An empty token sends neither.
func (a *testAPI) send(method, path string, request tenantRequest, access string, opts ...requestOption) *httptest.ResponseRecorder {
	a.t.Helper()
	for name, value := range request.path {
		path = strings.ReplaceAll(path, "{"+name+"}", value)
	}
	query := url.Values{}
	for name, value := range request.query {
		query.Set(name, value)
	}
	if access != "" {
		if request.key != "" {
			access = request.key
		}
		opts = append(opts, withAccess(access))
	}
	opts = append(opts, func(r *http.Request) { r.Header.Set("Idempotency-Key", uuid.NewString()) })
	return a.do(method, path+"?"+query.Encode(), request.body, opts...)
}

// idInput is one place where an operation takes an ID.
type idInput struct{ in, name string }

func (id idInput) String() string { return id.in + " " + id.name }

// replace returns own with this one ID taken from theirs.
func (id idInput) replace(t *testing.T, own, theirs tenantRequest) tenantRequest {
	t.Helper()
	switch id.in {
	case openapi3.ParameterInPath:
		require.Contains(t, own.path, id.name)
		own.path[id.name] = theirs.path[id.name]
	case openapi3.ParameterInQuery:
		require.Contains(t, own.query, id.name)
		// Alone, so that only this filter can hide the rows.
		for name := range own.query {
			if strings.HasSuffix(name, "_id") {
				delete(own.query, name)
			}
		}
		own.query[id.name] = theirs.query[id.name]
	case "body":
		body, ok := own.body.(map[string]any)
		require.True(t, ok)
		require.Contains(t, body, id.name)
		body[id.name] = theirs.body.(map[string]any)[id.name]
	default:
		require.Fail(t, "no way to test an ID in "+id.in)
	}
	return own
}

// idInputs finds the IDs an operation takes: every path parameter, and whatever
// else has a name ending in _id. external_id is a value of the caller.
func idInputs(item *openapi3.PathItem, op *openapi3.Operation) []idInput {
	isID := func(name string) bool { return strings.HasSuffix(name, "_id") && name != "external_id" }
	var ids []idInput
	for _, p := range slices.Concat(item.Parameters, op.Parameters) {
		if p.Value.In == openapi3.ParameterInPath || isID(p.Value.Name) {
			ids = append(ids, idInput{p.Value.In, p.Value.Name})
		}
	}
	if op.RequestBody == nil {
		return ids
	}
	var walk func(in string, schema *openapi3.Schema)
	walk = func(in string, schema *openapi3.Schema) {
		for name, property := range schema.Properties {
			if isID(name) {
				ids = append(ids, idInput{in, name})
			}
			walk("nested body", property.Value)
		}
		if schema.Items != nil {
			walk("nested body", schema.Items.Value)
		}
	}
	for _, content := range op.RequestBody.Value.Content {
		walk("body", content.Schema.Value)
	}
	return ids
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

	tenants := []tenant{{slug: "renovasi-rapi", signIn: first}, {slug: "biliar-88", signIn: second}}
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
		UNION ALL SELECT id::text FROM sessions WHERE org_id = $1
		UNION ALL SELECT id::text FROM sources WHERE org_id = $1
		UNION ALL SELECT v FROM partners, LATERAL (VALUES (id::text), (name::text)) t(v) WHERE org_id = $1
		UNION ALL SELECT v FROM leads, LATERAL (VALUES (id::text), (contact_name)) t(v) WHERE org_id = $1
		UNION ALL SELECT v FROM lead_notes, LATERAL (VALUES (id::text), (body)) t(v) WHERE org_id = $1
		UNION ALL SELECT v FROM api_keys, LATERAL (VALUES (id::text), (key_prefix)) t(v) WHERE org_id = $1
		UNION ALL SELECT v FROM invites, LATERAL (VALUES (id::text), (email::text)) t(v) WHERE org_id = $1
		UNION ALL SELECT id::text FROM audit_log WHERE org_id = $1
		UNION ALL SELECT id::text FROM import_jobs WHERE org_id = $1`, orgID)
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
