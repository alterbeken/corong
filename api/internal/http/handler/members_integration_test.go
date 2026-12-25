//go:build integration

package handler

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/service"
)

const (
	membersPath  = orgPath + "/members"
	auditPath    = orgPath + "/audit-log"
	switchPath   = "/api/v1/auth/switch"
	myOrgsPath   = "/api/v1/me/organizations"
	ownerEmail   = "sari@renovasirapi.id"
	noSuchUserID = "0197a1c0-0000-7000-8000-000000000000"
)

func (a *testAPI) userID(email string) string {
	a.t.Helper()
	return a.texts("SELECT id::text FROM users WHERE email = $1", email)[0]
}

// role is empty for someone who is not a member of the owner's organization.
func (a *testAPI) role(email string) string {
	a.t.Helper()
	return a.texts(`
		SELECT COALESCE((
			SELECT m.role FROM memberships m JOIN users u ON u.id = m.user_id
			WHERE u.email = $1 AND m.org_id = (SELECT id FROM organizations WHERE slug = 'renovasi-rapi')), '')`, email)[0]
}

func (a *testAPI) setRole(access, email, role string) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodPatch, membersPath+"/"+a.userID(email), map[string]string{"role": role}, withAccess(access))
}

func (a *testAPI) removeMember(access, email string) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodDelete, membersPath+"/"+a.userID(email), nil, withAccess(access))
}

// actions lists the audit log, oldest first.
func (a *testAPI) actions() []string {
	a.t.Helper()
	return a.texts("SELECT action || ' ' || meta::text FROM audit_log ORDER BY created_at, id")
}

// everyRole makes an organization with somebody of each role, besides the
// first owner.
func (a *testAPI) everyRole() map[string]signIn {
	a.t.Helper()
	a.register(ownerEmail, "Renovasi Rapi")
	signedIn := map[string]signIn{}
	for _, role := range []string{"owner", "admin", "viewer"} {
		signedIn[role] = a.addMember(ownerEmail, role+"@renovasirapi.id", role)
	}
	return signedIn
}

func TestPostgresMemberRoles(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	signedIn := a.everyRole()
	const target = "target@renovasirapi.id"
	a.addMember(ownerEmail, target, "viewer")
	roles := []string{"owner", "admin", "viewer"}
	mayAppoint := map[string][]string{"owner": roles, "admin": {"admin", "viewer"}}
	become := func(role string) {
		_, err := a.pool.Exec(t.Context(), `
			INSERT INTO memberships (org_id, user_id, role)
			SELECT o.id, u.id, $2 FROM organizations o, users u WHERE o.slug = 'renovasi-rapi' AND u.email = $1
			ON CONFLICT (org_id, user_id) DO UPDATE SET role = excluded.role`, target, role)
		require.NoError(t, err)
	}

	for _, actor := range roles {
		for _, from := range roles {
			for _, to := range roles {
				become(from)
				want, after := http.StatusForbidden, from
				if slices.Contains(mayAppoint[actor], from) && slices.Contains(mayAppoint[actor], to) {
					want, after = http.StatusOK, to
				}
				assert.Equal(t, want, a.setRole(signedIn[actor].access, target, to).Code, "%s makes %s %s", actor, from, to)
				assert.Equal(t, after, a.role(target), "%s makes %s %s", actor, from, to)
			}
			become(from)
			want, after := http.StatusForbidden, from
			if slices.Contains(mayAppoint[actor], from) {
				want, after = http.StatusNoContent, ""
			}
			assert.Equal(t, want, a.removeMember(signedIn[actor].access, target).Code, "%s removes %s", actor, from)
			assert.Equal(t, after, a.role(target), "%s removes %s", actor, from)
		}
	}
	assert.Equal(t, 1, a.count("SELECT count(*) FROM users WHERE email = $1", target), "the account stays")
}

func TestPostgresMemberChangesApplyAtOnce(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	const email = "budi@renovasirapi.id"
	budi := a.addMember(ownerEmail, email, "admin")
	require.Equal(t, http.StatusOK, a.get(membersPath, budi.access).Code)

	member := a.must(http.StatusOK, a.setRole(owner.access, email, "viewer"))
	assert.Equal(t, "viewer", member["role"])
	assert.Equal(t, email, member["user"].(map[string]any)["email"])
	assert.Equal(t, http.StatusForbidden, a.get(membersPath, budi.access).Code, "the same access token")
	a.must(http.StatusOK, a.setRole(owner.access, email, "viewer"))

	a.must(http.StatusNoContent, a.removeMember(owner.access, email))
	assert.Equal(t, http.StatusUnauthorized, a.get(orgPath, budi.access).Code, "the access token")
	assert.Equal(t, http.StatusUnauthorized, a.refresh(budi.refresh).Code, "the refresh token")
	assert.Equal(t, http.StatusNotFound, a.removeMember(owner.access, email).Code, "a second time")
	elsewhere := a.signedIn(a.login(email, testPassword))
	assert.Equal(t, "Usaha "+email, a.must(http.StatusOK, a.get(orgPath, elsewhere.access))["name"], "the own organization is still there")

	assert.Equal(t, []string{`member.role_changed {"to": "viewer", "from": "admin"}`, `member.removed {"role": "viewer"}`}, a.actions(),
		"setting the same role again is not a change")
	assert.Equal(t, []string{"role unknown_role"}, a.fieldCodes(a.setRole(owner.access, ownerEmail, "root")))
	rec := a.do(http.MethodPatch, membersPath+"/"+noSuchUserID, map[string]string{"role": "admin"}, withAccess(owner.access))
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestPostgresLastOwnerStays(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	a.addMember(ownerEmail, "budi@renovasirapi.id", "admin")

	assert.Equal(t, http.StatusConflict, a.setRole(owner.access, ownerEmail, "admin").Code)
	assert.Equal(t, http.StatusConflict, a.removeMember(owner.access, ownerEmail).Code)
	assert.Equal(t, "owner", a.role(ownerEmail))
	assert.Zero(t, a.count("SELECT count(*) FROM audit_log"))
	assert.Equal(t, http.StatusOK, a.get(orgPath, owner.access).Code, "still signed in")

	a.must(http.StatusOK, a.setRole(owner.access, "budi@renovasirapi.id", "owner"))
	a.must(http.StatusOK, a.setRole(owner.access, ownerEmail, "viewer"))
	assert.Equal(t, http.StatusForbidden, a.setRole(owner.access, ownerEmail, "owner").Code, "there is no way back on one's own")
}

// atOnce runs the calls so that all of them have begun and wait for the same
// organization before the first may go on.
func (a *testAPI) atOnce(calls ...func() *httptest.ResponseRecorder) []int {
	a.t.Helper()
	ctx := a.t.Context()
	tx, err := a.pool.Begin(ctx)
	require.NoError(a.t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx, "SELECT 1 FROM organizations WHERE slug = 'renovasi-rapi' FOR UPDATE")
	require.NoError(a.t, err)

	answers := make(chan int, len(calls))
	for _, call := range calls {
		go func() { answers <- call().Code }()
	}
	require.Eventually(a.t, func() bool {
		return a.count(`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`) == len(calls)
	}, 30*time.Second, 10*time.Millisecond, "every call has to wait for the lock")
	require.NoError(a.t, tx.Commit(ctx))

	codes := make([]int, len(calls))
	for i := range codes {
		codes[i] = <-answers
	}
	slices.Sort(codes)
	return codes
}

// holdOrganizations keeps every change to members and invites waiting until
// release. waitFor returns once that many calls have come that far.
func (a *testAPI) holdOrganizations() (waitFor func(calls int), release func()) {
	a.t.Helper()
	ctx := a.t.Context()
	tx, err := a.pool.Begin(ctx)
	require.NoError(a.t, err)
	// The pool waits for its connections when it closes.
	a.t.Cleanup(func() { _ = tx.Rollback(context.WithoutCancel(ctx)) })
	_, err = tx.Exec(ctx, "SELECT 1 FROM organizations FOR NO KEY UPDATE")
	require.NoError(a.t, err)

	waitFor = func(calls int) {
		a.t.Helper()
		require.Eventually(a.t, func() bool {
			return a.count(`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`) == calls
		}, 30*time.Second, 10*time.Millisecond, "every call has to wait for the lock")
	}
	return waitFor, func() {
		a.t.Helper()
		require.NoError(a.t, tx.Commit(ctx))
	}
}

// inTurn is atOnce in a known order: a call only begins once the one before waits
// for the organization, and Postgres lets them go on in that order. So are the
// answers. The pool may not have connections for more than two calls.
func (a *testAPI) inTurn(calls ...func() *httptest.ResponseRecorder) []int {
	a.t.Helper()
	waitFor, release := a.holdOrganizations()
	answers := make([]chan int, len(calls))
	for i, call := range calls {
		answers[i] = make(chan int, 1)
		go func() { answers[i] <- call().Code }()
		waitFor(i + 1)
	}
	release()
	codes := make([]int, len(calls))
	for i := range codes {
		codes[i] = <-answers[i]
	}
	return codes
}

func TestPostgresTwoOwnersAtOnce(t *testing.T) {
	t.Parallel()
	const first, second = ownerEmail, "budi@renovasirapi.id"
	type act func(a *testAPI, access, email string) *httptest.ResponseRecorder
	demote := func(a *testAPI, access, email string) *httptest.ResponseRecorder {
		return a.setRole(access, email, "viewer")
	}
	remove := func(a *testAPI, access, email string) *httptest.ResponseRecorder {
		return a.removeMember(access, email)
	}

	for _, tt := range []struct {
		name string
		do   [2]act
		// Whether they act on each other instead of themselves.
		eachOther bool
		// The second one finds that nobody else is an owner, or that they are not one
		// themselves anymore.
		codes []int
	}{
		{"both step down", [2]act{demote, demote}, false, []int{http.StatusOK, http.StatusConflict}},
		{"both leave", [2]act{remove, remove}, false, []int{http.StatusNoContent, http.StatusConflict}},
		{"each demotes the other", [2]act{demote, demote}, true, []int{http.StatusOK, http.StatusForbidden}},
		{"each removes the other", [2]act{remove, remove}, true, []int{http.StatusNoContent, http.StatusForbidden}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			a := newTestAPI(t)
			one := a.register(first, "Renovasi Rapi")
			two := a.addMember(first, second, "owner")
			targets := [2]string{first, second}
			if tt.eachOther {
				targets = [2]string{second, first}
			}

			codes := a.atOnce(
				func() *httptest.ResponseRecorder { return tt.do[0](a, one.access, targets[0]) },
				func() *httptest.ResponseRecorder { return tt.do[1](a, two.access, targets[1]) },
			)
			assert.Equal(t, tt.codes, codes)
			assert.Equal(t, 1, a.count(`SELECT count(*) FROM memberships m JOIN organizations o ON o.id = m.org_id
				WHERE o.slug = 'renovasi-rapi' AND m.role = 'owner'`))
			assert.Len(t, a.actions(), 1)
		})
	}
}

func TestPostgresMyOrganizations(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	tenants := twoTenants(a)

	// From either session the list is the same, and only theirs.
	for _, own := range tenants {
		items := a.must(http.StatusOK, a.get(myOrgsPath, own.access))["items"].([]any)
		require.Len(t, items, 2)
		assert.Equal(t, map[string]any{"id": tenants[1].id, "name": "Biliar 88", "role": "admin"}, items[0])
		assert.Equal(t, map[string]any{"id": tenants[0].id, "name": "Renovasi Rapi", "role": "owner"}, items[1])
	}
	budi := a.signedIn(a.login("budi@biliar88.id", testPassword))
	items := a.must(http.StatusOK, a.get(myOrgsPath, budi.access))["items"].([]any)
	require.Len(t, items, 1)
	assert.Equal(t, "Biliar 88", items[0].(map[string]any)["name"])
	assert.Equal(t, http.StatusUnauthorized, a.do(http.MethodGet, myOrgsPath, nil).Code)
}

func TestPostgresSwitchOrganization(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	tenants := twoTenants(a)
	to := func(id string) map[string]string { return map[string]string{"organization_id": id} }
	start := a.now
	sari := a.signedIn(a.login(ownerEmail, testPassword))
	require.Equal(t, "Biliar 88", a.must(http.StatusOK, a.get(orgPath, sari.access))["name"])

	a.now = start.AddDate(0, 0, 10)
	sari = a.signedIn(a.refresh(sari.refresh))
	switched := a.signedIn(a.do(http.MethodPost, switchPath, to(tenants[0].id), withAccess(sari.access), withRefresh(sari.refresh)))
	me := a.must(http.StatusOK, a.get("/api/v1/me", switched.access))
	assert.Equal(t, "Renovasi Rapi", me["organization"].(map[string]any)["name"])
	assert.Equal(t, "owner", me["role"])
	assert.Equal(t, http.StatusUnauthorized, a.get(orgPath, sari.access).Code, "the session before")
	assert.Equal(t, http.StatusUnauthorized, a.refresh(sari.refresh).Code, "its refresh token")
	again := a.do(http.MethodPost, switchPath, to(tenants[1].id), withAccess(sari.access), withRefresh(sari.refresh))
	assert.Equal(t, http.StatusUnauthorized, again.Code)

	budi := a.signedIn(a.login("budi@biliar88.id", testPassword))
	for _, id := range []string{tenants[0].id, noSuchUserID} {
		rec := a.do(http.MethodPost, switchPath, to(id), withAccess(budi.access), withRefresh(budi.refresh))
		assert.Equal(t, http.StatusNotFound, rec.Code, "not a member")
	}
	assert.Equal(t, http.StatusOK, a.get(orgPath, budi.access).Code, "and still signed in where he was")
	assert.Equal(t, http.StatusUnauthorized, a.do(http.MethodPost, switchPath, to(tenants[0].id)).Code)

	// Switching does not make a session last longer.
	a.now = start.Add(service.SessionTTL - time.Minute)
	switched = a.signedIn(a.refresh(switched.refresh))
	a.now = start.Add(service.SessionTTL + time.Minute)
	assert.Equal(t, http.StatusUnauthorized, a.refresh(switched.refresh).Code)
}

// An access token lasts 15 minutes. Whoever steals one must not get a session
// that lasts longer for it.
func TestPostgresAccessTokenAloneGetsNoSession(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	tenants := twoTenants(a)
	first, sari := a.signedIn(a.login(ownerEmail, testPassword)), a.signedIn(a.login(ownerEmail, testPassword))
	budi := a.signedIn(a.login("budi@biliar88.id", testPassword))
	used := sari.refresh
	sari = a.signedIn(a.refresh(used))
	owner := a.register("tono@klinik.example", "Klinik Tono")
	token := a.invite(owner.access, ownerEmail, "viewer").token

	for why, opts := range map[string][]requestOption{
		"no cookie":                     nil,
		"a used one":                    {withRefresh(used)},
		"another session of the person": {withRefresh(first.refresh)},
		"someone else's":                {withRefresh(budi.refresh)},
	} {
		opts = append(opts, withAccess(sari.access))
		assert.Equal(t, http.StatusUnauthorized, a.do(http.MethodPost, switchPath, map[string]string{"organization_id": tenants[0].id}, opts...).Code, why)
		assert.Equal(t, http.StatusUnauthorized, a.accept(token, map[string]string{}, opts...).Code, why)
	}
	current := a.do(http.MethodPost, switchPath, map[string]string{"organization_id": tenants[1].id}, withAccess(sari.access), withRefresh(sari.refresh))
	assert.Equal(t, []string{"organization_id current_organization"}, a.fieldCodes(current))
	for _, s := range []signIn{first, sari, budi} {
		a.signedIn(a.refresh(s.refresh)) // nobody was signed out
	}
}

func TestPostgresAuditLog(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	viewer := a.addMember(ownerEmail, "budi@renovasirapi.id", "viewer")
	step := func() { a.now = a.now.Add(time.Minute) }

	patch := func(body map[string]any) {
		step()
		a.must(http.StatusOK, a.do(http.MethodPatch, orgPath, body, withAccess(owner.access)))
	}
	patch(map[string]any{"name": "Renovasi Rapi Jaya", "timezone": "Asia/Jakarta", "store_contact_phones": true})
	patch(map[string]any{"name": "Renovasi Rapi Jaya"})
	step()
	key := a.newKey(owner.access, false)
	step()
	a.must(http.StatusNoContent, a.do(http.MethodDelete, keysPath+"/"+key.id, nil, withAccess(owner.access)))
	step()
	a.must(http.StatusOK, a.setRole(owner.access, "budi@renovasirapi.id", "admin"))
	a.must(http.StatusOK, a.setRole(owner.access, "budi@renovasirapi.id", "viewer"))
	step()
	invite := a.invite(owner.access, "dewi@renovasirapi.id", "viewer")
	step()
	a.must(http.StatusNoContent, a.do(http.MethodDelete, invitesPath+"/"+invite.id, nil, withAccess(owner.access)))

	var seen []map[string]any
	path := auditPath + "?limit=3"
	for pages := 1; ; pages++ {
		page := a.must(http.StatusOK, a.get(path, owner.access))
		for _, item := range page["items"].([]any) {
			seen = append(seen, item.(map[string]any))
		}
		next, more := page["next_cursor"].(string)
		if !more {
			assert.Equal(t, 3, pages)
			break
		}
		path = auditPath + "?limit=3&cursor=" + next
	}
	var actions []string
	for _, entry := range seen {
		actions = append(actions, entry["action"].(string))
		assert.Equal(t, "Sari Wulandari", entry["actor"].(map[string]any)["name"])
	}
	assert.Equal(t, []string{
		"invite.revoked", "invite.created", "member.role_changed", "member.role_changed", "api_key.revoked", "api_key.created", "organization.updated",
	}, actions, "newest first, and setting the same name again is not a change")
	assert.Nil(t, seen[0]["entity_name"], "the invite is gone")
	assert.Equal(t, map[string]any{"role": "viewer", "reason": "revoked"}, seen[0]["meta"])
	assert.Equal(t, map[string]any{"from": "admin", "to": "viewer"}, seen[2]["meta"], "the later of two at the same moment comes first")
	assert.Equal(t, "Sari Wulandari", seen[2]["entity_name"])
	assert.Equal(t, "Formulir situs", seen[4]["entity_name"])
	assert.Equal(t, map[string]any{"name": "Renovasi Rapi Jaya", "store_contact_phones": true}, seen[6]["meta"], "only what changed")
	assert.Zero(t, a.count("SELECT count(*) FROM audit_log WHERE meta::text LIKE '%@%'"))

	assert.Equal(t, []string{"cursor invalid"}, a.fieldCodes(a.get(auditPath+"?cursor=rusak", owner.access)))
	assert.Equal(t, http.StatusForbidden, a.get(auditPath, viewer.access).Code)
	_, err := uuid.Parse(seen[0]["id"].(string))
	assert.NoError(t, err)
}

func TestPostgresRemovedFromOneOfTwoOrganizations(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	tenants := twoTenants(a)
	budi := a.signedIn(a.login("budi@biliar88.id", testPassword))
	a.must(http.StatusNoContent, a.removeMember(budi.access, ownerEmail))

	assert.Equal(t, http.StatusUnauthorized, a.get(orgPath, tenants[1].access).Code)
	access := tenants[0].access
	rec := a.do(http.MethodPost, switchPath, map[string]string{"organization_id": tenants[1].id}, withAccess(access), withRefresh(tenants[0].refresh))
	assert.Equal(t, http.StatusNotFound, rec.Code)
	assert.Equal(t, "Renovasi Rapi", a.must(http.StatusOK, a.get(orgPath, access))["name"], "the session in the other one goes on")
	assert.Len(t, a.must(http.StatusOK, a.get(myOrgsPath, access))["items"], 1)
	sari := a.signedIn(a.login(ownerEmail, testPassword))
	assert.Equal(t, "Renovasi Rapi", a.must(http.StatusOK, a.get(orgPath, sari.access))["name"])
}

func TestPostgresSessionIsSwitchedOnce(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	tenants := twoTenants(a)
	const active = "SELECT count(*) FROM sessions WHERE revoked_at IS NULL"
	before := a.count(active)

	var wg sync.WaitGroup
	codes := make(chan int, 8)
	for range 8 {
		wg.Go(func() {
			codes <- a.do(http.MethodPost, switchPath, map[string]string{"organization_id": tenants[0].id},
				withAccess(tenants[1].access), withRefresh(tenants[1].refresh)).Code
		})
	}
	wg.Wait()
	close(codes)
	got := map[int]int{}
	for code := range codes {
		got[code]++
	}
	assert.Equal(t, map[int]int{http.StatusOK: 1, http.StatusUnauthorized: 7}, got)
	assert.Equal(t, before, a.count(active), "one session for the one that ended")
}

func TestPostgresRemovedMemberLeavesTheirWork(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	const email = "budi@renovasirapi.id"
	budi := a.addMember(ownerEmail, email, "admin")
	lead := a.newLead(budi.access, a.newSource(budi.access, "Website"), nil)
	key := a.newKey(budi.access, false)
	a.must(http.StatusCreated, a.post(importsPath, budi.access, csvFile{
		"prospek.csv", "created_at,contact_name,source\n2026-01-05,Rizal Hutagalung,Website\n",
	}))

	a.now = a.now.Add(time.Minute)
	a.must(http.StatusNoContent, a.removeMember(owner.access, email))
	a.must(http.StatusOK, a.get(leadsPath+"/"+lead, owner.access))
	a.must(http.StatusOK, a.ingest(key.key, "satu", ingestBody("WEB-1")))
	entries := a.must(http.StatusOK, a.get(auditPath, owner.access))["items"].([]any)
	require.Len(t, entries, 2)
	removed, created := entries[0].(map[string]any), entries[1].(map[string]any)
	assert.Equal(t, "member.removed", removed["action"])
	assert.Equal(t, a.userID(email), removed["entity_id"])
	assert.Equal(t, "Sari Wulandari", removed["entity_name"], "the account still has a name")
	assert.Equal(t, "api_key.created", created["action"])
	assert.Equal(t, a.userID(email), created["actor"].(map[string]any)["id"])
}

func TestPostgresAuditLogPagesAtTheSameMoment(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	tenants := twoTenants(a)
	id := func(n int) string { return fmt.Sprintf("0197a1c0-0000-7000-8000-%012d", n) }
	// 1 to 5 share one moment, 6 is a microsecond earlier and 7 a microsecond later.
	// The other organization has 11 to 17 at the same times.
	for i, tenant := range tenants {
		for n, micros := range []int{500, 500, 500, 500, 500, 499, 501} {
			_, err := a.pool.Exec(t.Context(), `
				INSERT INTO audit_log (id, org_id, actor_user_id, action, entity, entity_id, created_at)
				SELECT $1, $2, id, 'lead.deleted', 'lead', $1, '2026-03-01 09:00:00Z'::timestamptz + $3 * interval '1 microsecond'
				FROM users WHERE email = $4`, id(10*i+n+1), tenant.id, micros, ownerEmail)
			require.NoError(t, err)
		}
	}
	page := func(access, cursor string) (ids []string, next string) {
		body := a.must(http.StatusOK, a.get(auditPath+"?limit=2&cursor="+cursor, access))
		for _, item := range body["items"].([]any) {
			ids = append(ids, item.(map[string]any)["id"].(string))
		}
		next, _ = body["next_cursor"].(string)
		return ids, next
	}

	first, afterFirst := page(tenants[0].access, "")
	second, afterSecond := page(tenants[0].access, afterFirst)
	third, afterThird := page(tenants[0].access, afterSecond)
	last, end := page(tenants[0].access, afterThird)
	assert.Equal(t, [][]string{{id(7), id(5)}, {id(4), id(3)}, {id(2), id(1)}, {id(6)}}, [][]string{first, second, third, last})
	assert.Empty(t, end)

	// A cursor is only a position. The IDs of the other organization at that moment
	// are all higher than 3, so only its earlier entry comes after it.
	foreign, end := page(tenants[1].access, afterSecond)
	assert.Equal(t, []string{id(16)}, foreign)
	assert.Empty(t, end)
}
