//go:build integration

package handler

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/service"
)

const (
	invitesPath = orgPath + "/invites"
	testAppURL  = "https://corong.example"
	dewiEmail   = "dewi@renovasirapi.id"
)

// outbox keeps what would have been sent.
type outbox struct {
	mu   sync.Mutex
	sent []message
	fail error
	// Answers for the next message instead, if set, and can do something before.
	next func(message) error
}

type message struct{ to, subject, text string }

func (o *outbox) Send(_ context.Context, to, subject, text string) error {
	if next := o.next; next != nil {
		o.next = nil
		return next(message{to, subject, text})
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.fail != nil {
		return o.fail
	}
	o.sent = append(o.sent, message{to, subject, text})
	return nil
}

func (o *outbox) last(t *testing.T) message {
	t.Helper()
	o.mu.Lock()
	defer o.mu.Unlock()
	require.NotEmpty(t, o.sent)
	return o.sent[len(o.sent)-1]
}

type invite struct{ id, token string }

var inviteLink = regexp.MustCompile(`https://corong\.example/undangan#([A-Za-z0-9_-]{43})\n`)

// invite sends one and reads the token from the email.
func (a *testAPI) invite(access, email, role string) invite {
	a.t.Helper()
	body := a.must(http.StatusCreated, a.post(invitesPath, access, map[string]string{"email": email, "role": role}))
	found := inviteLink.FindStringSubmatch(a.outbox.last(a.t).text)
	require.Len(a.t, found, 2, a.outbox.last(a.t).text)
	return invite{body["id"].(string), found[1]}
}

func (a *testAPI) accept(token string, body map[string]string, opts ...requestOption) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodPost, "/api/v1/invites/"+token+"/accept", body, opts...)
}

func newAccount(name string) map[string]string {
	return map[string]string{"display_name": name, "password": testPassword}
}

func TestPostgresInviteANewAccount(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")

	rec := a.post(invitesPath, owner.access, map[string]string{"email": "Dewi@RenovasiRapi.id", "role": "admin"})
	created := a.must(http.StatusCreated, rec)
	mail := a.outbox.last(t)
	token := inviteLink.FindStringSubmatch(mail.text)[1]
	assert.NotContains(t, rec.Body.String(), token, "whoever invites must not be able to accept")
	assert.Equal(t, "Dewi@RenovasiRapi.id", mail.to)
	assert.Equal(t, "Undangan ke Renovasi Rapi di Corong", mail.subject)
	assert.Contains(t, mail.text, "Sari Wulandari mengundang Anda ke Renovasi Rapi di Corong, sebagai admin.")
	assert.NotContains(t, mail.text, ownerEmail, "nobody has checked that it is hers")
	assert.Equal(t, a.now.AddDate(0, 0, 7).Format(time.RFC3339), created["expires_at"])
	assert.Equal(t, map[string]any{"id": a.userID(ownerEmail), "name": "Sari Wulandari"}, created["invited_by"])
	assert.Zero(t, a.count("SELECT count(*) FROM invites t WHERE t::text LIKE '%' || $1 || '%'", token), "the database only has the hash")

	listed := a.get(invitesPath, owner.access)
	assert.Equal(t, []any{created}, a.must(http.StatusOK, listed)["items"])

	assert.Equal(t, []string{"display_name required"}, a.fieldCodes(a.accept(token, map[string]string{"password": testPassword})))
	assert.Equal(t, []string{"password required"}, a.fieldCodes(a.accept(token, map[string]string{})))
	weak := newAccount("Dewi Lestari")
	weak["password"] = "pendek"
	assert.Len(t, a.fieldCodes(a.accept(token, weak)), 1)
	assert.Len(t, a.fieldCodes(a.accept(token, newAccount(" "))), 1)

	dewi := a.signedIn(a.accept(token, newAccount(" Dewi Lestari ")))
	me := a.must(http.StatusOK, a.get("/api/v1/me", dewi.access))
	assert.Equal(t, "Dewi Lestari", me["user"].(map[string]any)["display_name"])
	assert.Equal(t, "admin", me["role"])
	assert.Equal(t, "Renovasi Rapi", me["organization"].(map[string]any)["name"])
	a.signedIn(a.login(dewiEmail, testPassword))
	assert.Equal(t, 1, a.count("SELECT count(*) FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1", dewiEmail),
		"no organization of their own")

	assert.Equal(t, http.StatusNotFound, a.accept(token, newAccount("Orang Lain")).Code, "works once")
	assert.Empty(t, a.must(http.StatusOK, a.get(invitesPath, owner.access))["items"])
	assert.Equal(t, []string{`invite.created {"role": "admin"}`, `invite.accepted {"role": "admin"}`}, a.actions())
	entry := a.must(http.StatusOK, a.get(auditPath, owner.access))["items"].([]any)[0].(map[string]any)
	assert.Equal(t, "Dewi Lestari", entry["actor"].(map[string]any)["name"])
	assert.Equal(t, "Dewi@RenovasiRapi.id", entry["entity_name"])
}

func TestPostgresInviteAnExistingAccount(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	start := a.now
	dewi := a.register(dewiEmail, "Dewi Interior")
	budi := a.register("budi@biliar88.id", "Biliar 88")
	token := a.invite(owner.access, "DEWI@renovasirapi.id", "viewer").token

	assert.Equal(t, http.StatusConflict, a.accept(token, newAccount("Dewi")).Code)
	assert.Equal(t, http.StatusUnauthorized, a.accept(token, map[string]string{"password": testPassword + " salah"}).Code)
	assert.Equal(t, http.StatusForbidden, a.accept(token, map[string]string{}, withAccess(budi.access)).Code, "another email")
	// Even with the right password: whoever is signed in is the one who joins.
	assert.Equal(t, http.StatusForbidden, a.accept(token, map[string]string{"password": testPassword}, withAccess(budi.access)).Code)
	assert.Equal(t, http.StatusUnauthorized, a.accept(token, map[string]string{"password": testPassword}, withAccess("rusak")).Code)
	assert.Empty(t, a.role(dewiEmail))
	assert.Equal(t, http.StatusOK, a.get(orgPath, budi.access).Code, "a refusal does not sign anyone out")

	a.now = start.AddDate(0, 0, 2)
	dewi = a.signedIn(a.refresh(dewi.refresh))
	joined := a.signedIn(a.accept(token, map[string]string{}, withAccess(dewi.access), withRefresh(dewi.refresh)))
	assert.Equal(t, "Renovasi Rapi", a.must(http.StatusOK, a.get(orgPath, joined.access))["name"])
	assert.Equal(t, "viewer", a.role(dewiEmail))
	assert.Equal(t, http.StatusUnauthorized, a.refresh(dewi.refresh).Code, "the session before")
	assert.Len(t, a.must(http.StatusOK, a.get(myOrgsPath, joined.access))["items"], 2)
	owner = a.signedIn(a.login(ownerEmail, testPassword))
	assert.Equal(t, []string{"email already_member"}, a.fieldCodes(a.post(invitesPath, owner.access, map[string]string{"email": dewiEmail, "role": "admin"})))

	a.now = start.Add(service.SessionTTL + time.Minute)
	assert.Equal(t, http.StatusUnauthorized, a.refresh(joined.refresh).Code, "joining does not make a session last longer")
}

// The sign-in form has nowhere to take someone without an organization.
func TestPostgresInviteAnAccountWithoutOrganization(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	a.signedIn(a.accept(a.invite(owner.access, dewiEmail, "viewer").token, newAccount("Dewi Lestari")))
	a.must(http.StatusNoContent, a.removeMember(owner.access, dewiEmail))
	require.Equal(t, http.StatusForbidden, a.login(dewiEmail, testPassword).Code)

	token := a.invite(owner.access, dewiEmail, "admin").token
	a.signedIn(a.accept(token, map[string]string{"password": testPassword}))
	assert.Equal(t, "admin", a.role(dewiEmail))
}

func TestPostgresInvitesThatNoLongerWork(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	refused := func(token, why string) {
		t.Helper()
		assert.Equal(t, http.StatusNotFound, a.accept(token, newAccount("Dewi Lestari")).Code, why)
	}
	refused("tidak-ada", "made up")

	first := a.invite(owner.access, dewiEmail, "viewer")
	second := a.invite(owner.access, "Dewi@renovasirapi.id", "admin")
	refused(first.token, "replaced")
	assert.Len(t, a.must(http.StatusOK, a.get(invitesPath, owner.access))["items"], 1)

	revoke := func() int {
		return a.do(http.MethodDelete, invitesPath+"/"+second.id, nil, withAccess(owner.access)).Code
	}
	assert.Equal(t, http.StatusNoContent, revoke())
	assert.Equal(t, http.StatusNotFound, revoke())
	refused(second.token, "revoked")

	third := a.invite(owner.access, dewiEmail, "viewer")
	a.now = a.now.AddDate(0, 0, 7)
	owner = a.signedIn(a.login(ownerEmail, testPassword))
	refused(third.token, "expired")
	assert.Len(t, a.must(http.StatusOK, a.get(invitesPath, owner.access))["items"], 1, "an expired one is still shown")
	assert.Zero(t, a.count("SELECT count(*) FROM users WHERE email = $1", dewiEmail))
	a.signedIn(a.accept(a.invite(owner.access, dewiEmail, "viewer").token, newAccount("Dewi Lestari")))

	assert.Equal(t, []string{
		`invite.created {"role": "viewer"}`,
		`invite.revoked {"role": "viewer", "reason": "replaced"}`, `invite.created {"role": "admin"}`,
		`invite.revoked {"role": "admin", "reason": "revoked"}`, `invite.created {"role": "viewer"}`,
		`invite.revoked {"role": "viewer", "reason": "replaced"}`, `invite.created {"role": "viewer"}`,
		`invite.accepted {"role": "viewer"}`,
	}, a.actions())
}

func TestPostgresInviteRoles(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	signedIn := a.everyRole()
	mayInvite := map[string]map[string]bool{
		"owner":  {"owner": true, "admin": true, "viewer": true},
		"admin":  {"admin": true, "viewer": true},
		"viewer": {},
	}
	for actor, allowed := range mayInvite {
		access := signedIn[actor].access
		list := http.StatusOK
		if actor == "viewer" {
			list = http.StatusForbidden
		}
		assert.Equal(t, list, a.get(invitesPath, access).Code, actor)

		for _, role := range []string{"owner", "admin", "viewer"} {
			create, revoke := http.StatusForbidden, http.StatusForbidden
			if allowed[role] {
				create, revoke = http.StatusCreated, http.StatusNoContent
			}
			email := actor + "-" + role + "@undangan.example"
			assert.Equal(t, create, a.post(invitesPath, access, map[string]string{"email": email, "role": role}).Code, "%s invites %s", actor, role)

			waiting := a.invite(signedIn["owner"].access, "menunggu-"+email, role)
			replace := a.post(invitesPath, access, map[string]string{"email": "menunggu-" + email, "role": "viewer"})
			assert.Equal(t, create, replace.Code, "%s replaces an invite as %s", actor, role)
			if create == http.StatusCreated {
				waiting = a.invite(signedIn["owner"].access, "menunggu-"+email, role)
			}
			rec := a.do(http.MethodDelete, invitesPath+"/"+waiting.id, nil, withAccess(access))
			assert.Equal(t, revoke, rec.Code, "%s revokes an invite as %s", actor, role)
		}
	}
	owner := signedIn["owner"].access
	assert.Equal(t, []string{"role unknown_role"}, a.fieldCodes(a.post(invitesPath, owner, map[string]string{"email": dewiEmail, "role": "root"})))
	for _, email := range []string{"", "bukan-email", "a@b.id\r\nBcc: c@d.id", "Dewi <dewi@renovasirapi.id>"} {
		assert.Len(t, a.fieldCodes(a.post(invitesPath, owner, map[string]string{"email": email, "role": "viewer"})), 1, email)
	}
}

func TestPostgresInviteThatCannotBeSent(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	a.outbox.fail = errors.New("the server answered 451")

	rec := a.post(invitesPath, owner.access, map[string]string{"email": dewiEmail, "role": "viewer"})
	assert.Equal(t, http.StatusServiceUnavailable, rec.Code)
	assert.Empty(t, rec.Header().Get("Retry-After"))
	assert.Empty(t, a.must(http.StatusOK, a.get(invitesPath, owner.access))["items"])
	assert.Equal(t, `invite.revoked {"role": "viewer", "reason": "not_sent"}`, a.actions()[1])
	assert.Contains(t, a.logs.String(), "the server answered 451")
	assert.NotContains(t, a.logs.String(), dewiEmail)
}

func TestPostgresInviteWithoutAMailServer(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.noMail = true })
	owner := a.register(ownerEmail, "Renovasi Rapi")

	body := a.must(http.StatusConflict, a.post(invitesPath, owner.access, map[string]string{"email": dewiEmail, "role": "viewer"}))
	assert.Contains(t, body["detail"], "not set up to send email")
	assert.Zero(t, a.count("SELECT count(*) FROM invites"))
	assert.Zero(t, a.count("SELECT count(*) FROM audit_log"))
}

// The path of a request has the token in it, and somebody can mistype the rest.
func TestPostgresInviteTokensStayOutOfTheLogs(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	token := a.invite(owner.access, dewiEmail, "viewer").token
	path := "/api/v1/invites/" + token

	assert.Equal(t, http.StatusUnprocessableEntity, a.accept(token, map[string]string{}).Code)
	assert.Equal(t, http.StatusMethodNotAllowed, a.do(http.MethodGet, path+"/accept", nil).Code)
	assert.Equal(t, http.StatusNotFound, a.do(http.MethodPost, path+"/accept/", nil).Code)
	assert.Equal(t, http.StatusNotFound, a.do(http.MethodGet, path, nil).Code)
	assert.Equal(t, http.StatusUnsupportedMediaType, a.do(http.MethodPost, path+"/accept", csvFile{"a.csv", "x"}).Code)
	a.signedIn(a.accept(token, newAccount("Dewi Lestari")))
	assert.Equal(t, http.StatusNotFound, a.accept(token, newAccount("Dewi Lestari")).Code)
	// A fault of the API logs more than usual.
	_, err := a.pool.Exec(t.Context(), "ALTER TABLE invites RENAME TO invites_gone")
	require.NoError(t, err)
	assert.Equal(t, http.StatusInternalServerError, a.accept(token, newAccount("Dewi Lestari")).Code)

	logs := a.logs.String()
	assert.Contains(t, logs, "/api/v1/invites/{token}/accept")
	assert.Contains(t, logs, "request failed")
	assert.NotContains(t, logs, token)
	assert.NotContains(t, logs, dewiEmail)
}

func TestPostgresInviteLimits(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.rates.Invite, s.rates.SignIn = 2, 5 })
	owner := a.register(ownerEmail, "Renovasi Rapi")
	token := a.invite(owner.access, dewiEmail, "viewer").token
	a.invite(owner.access, "budi@renovasirapi.id", "viewer")

	rec := a.post(invitesPath, owner.access, map[string]string{"email": "tono@renovasirapi.id", "role": "viewer"})
	assert.Equal(t, http.StatusTooManyRequests, rec.Code)
	assert.Equal(t, "30", rec.Header().Get("Retry-After"))
	assert.Len(t, a.outbox.sent, 2)
	assert.Equal(t, http.StatusOK, a.get(invitesPath, owner.access).Code, "only sending is limited")

	// Registering was the first of five.
	for i := range 4 {
		assert.Equal(t, http.StatusNotFound, a.accept("tebakan", newAccount("Dewi")).Code, i)
	}
	assert.Equal(t, http.StatusTooManyRequests, a.accept(token, newAccount("Dewi Lestari")).Code)
	assert.Equal(t, http.StatusTooManyRequests, a.accept(token, map[string]string{}, withAccess(owner.access)).Code, "nor with a session")
}

func TestPostgresInviteUsedTwiceAtOnce(t *testing.T) {
	t.Parallel()
	for name, tt := range map[string]struct {
		second func(a *testAPI, owner signIn, i invite) *httptest.ResponseRecorder
	}{
		"accepted twice": {func(a *testAPI, _ signIn, i invite) *httptest.ResponseRecorder {
			return a.accept(i.token, newAccount("Dewi Kedua"))
		}},
		"accepted and revoked": {func(a *testAPI, owner signIn, i invite) *httptest.ResponseRecorder {
			return a.do(http.MethodDelete, invitesPath+"/"+i.id, nil, withAccess(owner.access))
		}},
		"accepted and replaced": {func(a *testAPI, owner signIn, _ invite) *httptest.ResponseRecorder {
			return a.post(invitesPath, owner.access, map[string]string{"email": dewiEmail, "role": "admin"})
		}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newTestAPI(t)
			owner := a.register(ownerEmail, "Renovasi Rapi")
			i := a.invite(owner.access, dewiEmail, "viewer")
			codes := a.atOnce(
				func() *httptest.ResponseRecorder { return a.accept(i.token, newAccount("Dewi Lestari")) },
				func() *httptest.ResponseRecorder { return tt.second(a, owner, i) },
			)
			assert.Less(t, codes[0], 300)
			assert.Contains(t, []int{http.StatusNotFound, http.StatusUnprocessableEntity}, codes[1], "only one of them can win")
			members := a.count("SELECT count(*) FROM memberships")
			accepted := strings.Contains(strings.Join(a.actions(), "\n"), "invite.accepted")
			assert.Equal(t, accepted, members == 2)
		})
	}
}

func TestPostgresInviteUntilTheLastSecond(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	token := a.invite(owner.access, dewiEmail, "viewer").token

	a.now = a.now.AddDate(0, 0, 7).Add(-time.Second)
	a.signedIn(a.accept(token, newAccount("Dewi Lestari")))
	assert.Equal(t, "viewer", a.role(dewiEmail))

	owner = a.signedIn(a.login(ownerEmail, testPassword))
	again := a.post(invitesPath, owner.access, map[string]string{"email": "DEWI@RenovasiRapi.id", "role": "admin"})
	assert.Equal(t, []string{"email already_member"}, a.fieldCodes(again), "in capitals too")
}

func TestPostgresInviteWhoComesFirst(t *testing.T) {
	t.Parallel()
	type call func(a *testAPI, owner signIn, i invite) *httptest.ResponseRecorder
	accept := func(a *testAPI, _ signIn, i invite) *httptest.ResponseRecorder {
		return a.accept(i.token, newAccount("Dewi Lestari"))
	}
	revoke := func(a *testAPI, owner signIn, i invite) *httptest.ResponseRecorder {
		return a.do(http.MethodDelete, invitesPath+"/"+i.id, nil, withAccess(owner.access))
	}
	replace := func(a *testAPI, owner signIn, _ invite) *httptest.ResponseRecorder {
		return a.post(invitesPath, owner.access, map[string]string{"email": dewiEmail, "role": "admin"})
	}

	for name, tt := range map[string]struct {
		calls [2]call
		codes []int
		role  string
	}{
		"accepted, then revoked":  {[2]call{accept, revoke}, []int{http.StatusOK, http.StatusNotFound}, "viewer"},
		"accepted, then replaced": {[2]call{accept, replace}, []int{http.StatusOK, http.StatusUnprocessableEntity}, "viewer"},
		"revoked, then accepted":  {[2]call{revoke, accept}, []int{http.StatusNoContent, http.StatusNotFound}, ""},
		"replaced, then accepted": {[2]call{replace, accept}, []int{http.StatusCreated, http.StatusNotFound}, ""},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newTestAPI(t)
			owner := a.register(ownerEmail, "Renovasi Rapi")
			i := a.invite(owner.access, dewiEmail, "viewer")
			assert.Equal(t, tt.codes, a.inTurn(
				func() *httptest.ResponseRecorder { return tt.calls[0](a, owner, i) },
				func() *httptest.ResponseRecorder { return tt.calls[1](a, owner, i) },
			))
			assert.Equal(t, tt.role, a.role(dewiEmail))
			accounts := a.count("SELECT count(*) FROM users WHERE email = $1", dewiEmail)
			assert.Equal(t, tt.role != "", accounts == 1, "a refusal leaves no account behind")
		})
	}
}

// Both find that there is no account for the email yet.
func TestPostgresInvitesOfTwoOrganizationsAtOnce(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	sari := a.register(ownerEmail, "Renovasi Rapi")
	budi := a.register("budi@biliar88.id", "Biliar 88")
	tokens := []string{a.invite(sari.access, dewiEmail, "viewer").token, a.invite(budi.access, "Dewi@RenovasiRapi.id", "admin").token}

	codes := a.inTurn(
		func() *httptest.ResponseRecorder { return a.accept(tokens[0], newAccount("Dewi Lestari")) },
		func() *httptest.ResponseRecorder { return a.accept(tokens[1], newAccount("Dewi Lestari")) },
	)
	assert.ElementsMatch(t, []int{http.StatusOK, http.StatusConflict}, codes)
	assert.Equal(t, 1, a.count("SELECT count(*) FROM users WHERE email = $1", dewiEmail))

	// The refusal did not use the other invite up.
	left := tokens[0]
	if codes[0] == http.StatusOK {
		left = tokens[1]
	}
	dewi := a.signedIn(a.accept(left, map[string]string{"password": testPassword}))
	assert.Len(t, a.must(http.StatusOK, a.get(myOrgsPath, dewi.access))["items"], 2)
}

func TestPostgresInviteAcceptedWhileSigningOut(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	dewi := a.register(dewiEmail, "Dewi Interior")
	token := a.invite(owner.access, dewiEmail, "viewer").token

	waitFor, release := a.holdOrganizations()
	answer := make(chan int, 1)
	go func() {
		answer <- a.accept(token, map[string]string{}, withAccess(dewi.access), withRefresh(dewi.refresh)).Code
	}()
	waitFor(1)
	assert.Equal(t, http.StatusNoContent, a.do(http.MethodPost, "/api/v1/auth/logout", nil, withRefresh(dewi.refresh)).Code)
	release()
	assert.Equal(t, http.StatusUnauthorized, <-answer, "the session is over")
	assert.Empty(t, a.role(dewiEmail))
	a.signedIn(a.accept(token, map[string]string{"password": testPassword})) // the invite is still there
}

// Or an admin could invite a second address before being removed and come back.
func TestPostgresInviteEndsWithTheRoleOfItsSender(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	budi := a.addMember(ownerEmail, "budi@renovasirapi.id", "admin")
	tono := a.addMember(ownerEmail, "tono@renovasirapi.id", "owner")
	other := a.register("budi@biliar88.id", "Biliar 88")
	elsewhere := a.invite(other.access, dewiEmail, "viewer").token
	fromBudi := a.invite(budi.access, dewiEmail, "admin").token
	ownerFromTono := a.invite(tono.access, "made@renovasirapi.id", "owner").token
	viewerFromTono := a.invite(tono.access, "wayan@renovasirapi.id", "viewer").token
	fromSari := a.invite(owner.access, "ketut@renovasirapi.id", "owner").token
	before := a.actions()
	// Who sent an invite is not looked up there.
	_, err := a.pool.Exec(t.Context(), "DELETE FROM audit_log")
	require.NoError(t, err)

	a.now = a.now.Add(time.Minute)
	a.must(http.StatusNoContent, a.removeMember(owner.access, "budi@renovasirapi.id"))
	assert.Equal(t, http.StatusNotFound, a.accept(fromBudi, newAccount("Dewi Lestari")).Code)

	a.must(http.StatusOK, a.setRole(owner.access, "tono@renovasirapi.id", "admin"))
	assert.Equal(t, http.StatusNotFound, a.accept(ownerFromTono, newAccount("I Made Arnawa")).Code)
	a.signedIn(a.accept(viewerFromTono, newAccount("Wayan Sudira"))) // an admin may still send that one
	a.signedIn(a.accept(fromSari, newAccount("Ketut Rai")))
	a.signedIn(a.accept(elsewhere, newAccount("Dewi Lestari")))
	require.Len(t, before, 5)
	assert.Equal(t, []string{
		`member.removed {"role": "admin"}`, `invite.revoked {"role": "admin", "reason": "sender"}`,
		`member.role_changed {"to": "admin", "from": "owner"}`, `invite.revoked {"role": "owner", "reason": "sender"}`,
	}, a.actions()[:4])
}

func TestPostgresInvitesNameTheirSender(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	owner := a.register(ownerEmail, "Renovasi Rapi")
	budi := a.addMember(ownerEmail, "budi@renovasirapi.id", "admin")
	_, err := a.pool.Exec(t.Context(), "UPDATE users SET display_name = 'Budi Santoso' WHERE email = 'budi@renovasirapi.id'")
	require.NoError(t, err)
	senders := func() map[string]string {
		found := map[string]string{}
		for _, item := range a.must(http.StatusOK, a.get(invitesPath, owner.access))["items"].([]any) {
			invite := item.(map[string]any)
			found[invite["email"].(string)] = invite["invited_by"].(map[string]any)["name"].(string)
		}
		return found
	}

	a.invite(owner.access, dewiEmail, "viewer")
	a.invite(budi.access, "tono@renovasirapi.id", "viewer")
	assert.Equal(t, map[string]string{dewiEmail: "Sari Wulandari", "tono@renovasirapi.id": "Budi Santoso"}, senders())

	a.outbox.next = func(message) error { return errors.New("the server answered 451") }
	assert.Equal(t, http.StatusServiceUnavailable, a.post(invitesPath, budi.access, map[string]string{"email": dewiEmail, "role": "admin"}).Code)
	assert.Equal(t, "Sari Wulandari", senders()[dewiEmail], "the earlier invite is back with its own sender")

	a.invite(budi.access, dewiEmail, "admin")
	assert.Equal(t, "Budi Santoso", senders()[dewiEmail], "whoever replaces an invite is its sender")
}

func TestPostgresInvitesForOneAddress(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	for i := range 5 {
		sender := a.register(fmt.Sprintf("pemilik%d@usaha.example", i), "Renovasi Rapi")
		a.invite(sender.access, dewiEmail, "viewer")
	}
	another := a.register(ownerEmail, "Biliar 88")
	rec := a.post(invitesPath, another.access, map[string]string{"email": "DEWI@renovasirapi.id", "role": "viewer"})
	assert.Equal(t, http.StatusTooManyRequests, rec.Code)
	assert.Equal(t, "720", rec.Header().Get("Retry-After"))
	assert.Empty(t, a.must(http.StatusOK, a.get(invitesPath, another.access))["items"])
	a.invite(another.access, "budi@renovasirapi.id", "viewer")
}

func TestPostgresInviteBySomeoneDemotedMeanwhile(t *testing.T) {
	t.Parallel()
	const budiEmail = "budi@renovasirapi.id"
	for name, tt := range map[string]struct {
		change func(a *testAPI, owner signIn) *httptest.ResponseRecorder
		then   func(a *testAPI, budi signIn, waiting invite) *httptest.ResponseRecorder
		codes  []int
	}{
		"demoted, then invites": {
			func(a *testAPI, owner signIn) *httptest.ResponseRecorder {
				return a.setRole(owner.access, budiEmail, "viewer")
			},
			func(a *testAPI, budi signIn, _ invite) *httptest.ResponseRecorder {
				return a.post(invitesPath, budi.access, map[string]string{"email": dewiEmail, "role": "admin"})
			},
			[]int{http.StatusOK, http.StatusForbidden},
		},
		"removed, then revokes": {
			func(a *testAPI, owner signIn) *httptest.ResponseRecorder {
				return a.removeMember(owner.access, budiEmail)
			},
			func(a *testAPI, budi signIn, waiting invite) *httptest.ResponseRecorder {
				return a.do(http.MethodDelete, invitesPath+"/"+waiting.id, nil, withAccess(budi.access))
			},
			[]int{http.StatusNoContent, http.StatusForbidden},
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newTestAPI(t)
			owner := a.register(ownerEmail, "Renovasi Rapi")
			budi := a.addMember(ownerEmail, budiEmail, "admin")
			waiting := a.invite(owner.access, "tono@renovasirapi.id", "viewer")

			assert.Equal(t, tt.codes, a.inTurn(
				func() *httptest.ResponseRecorder { return tt.change(a, owner) },
				func() *httptest.ResponseRecorder { return tt.then(a, budi, waiting) },
			))
			assert.Len(t, a.outbox.sent, 1, "nothing was sent for him")
			assert.Len(t, a.must(http.StatusOK, a.get(invitesPath, owner.access))["items"], 1)
		})
	}
}

// The email goes out after the invite was saved, so something can happen to the
// invite before the mail server turns out to have failed.
func TestPostgresInviteChangesBeforeTheMailFails(t *testing.T) {
	t.Parallel()
	broken := errors.New("the server answered 451")
	body := map[string]string{"email": dewiEmail, "role": "viewer"}
	open := func(a *testAPI, owner signIn) []any {
		return a.must(http.StatusOK, a.get(invitesPath, owner.access))["items"].([]any)
	}

	t.Run("accepted", func(t *testing.T) {
		t.Parallel()
		a := newTestAPI(t)
		owner := a.register(ownerEmail, "Renovasi Rapi")
		a.outbox.next = func(m message) error {
			a.signedIn(a.accept(inviteLink.FindStringSubmatch(m.text)[1], newAccount("Dewi Lestari")))
			return broken
		}
		assert.Equal(t, http.StatusServiceUnavailable, a.post(invitesPath, owner.access, body).Code)
		assert.Equal(t, "viewer", a.role(dewiEmail), "whoever joined stays")
		assert.Equal(t, []string{`invite.created {"role": "viewer"}`, `invite.accepted {"role": "viewer"}`}, a.actions())
		assert.NotContains(t, a.logs.String(), "unsent invite not removed")
	})

	t.Run("replaced", func(t *testing.T) {
		t.Parallel()
		a := newTestAPI(t)
		owner := a.register(ownerEmail, "Renovasi Rapi")
		var second invite
		a.outbox.next = func(message) error {
			second = a.invite(owner.access, dewiEmail, "admin")
			return broken
		}
		assert.Equal(t, http.StatusServiceUnavailable, a.post(invitesPath, owner.access, body).Code)
		assert.Len(t, open(a, owner), 1, "only its own invite is taken back")
		a.signedIn(a.accept(second.token, newAccount("Dewi Lestari")))
		assert.Equal(t, "admin", a.role(dewiEmail))
	})

	t.Run("abandoned", func(t *testing.T) {
		t.Parallel()
		a := newTestAPI(t)
		owner := a.register(ownerEmail, "Renovasi Rapi")
		ctx, closeTab := context.WithCancel(t.Context())
		defer closeTab()
		a.outbox.next = func(message) error {
			closeTab()
			return broken
		}
		a.do(http.MethodPost, invitesPath, body, withAccess(owner.access), func(r *http.Request) { *r = *r.WithContext(ctx) })
		require.Error(t, ctx.Err())
		assert.Empty(t, open(a, owner))
		assert.Equal(t, `invite.revoked {"role": "viewer", "reason": "not_sent"}`, a.actions()[1])
	})

	t.Run("sent again", func(t *testing.T) {
		t.Parallel()
		a := newTestAPI(t)
		owner := a.register(ownerEmail, "Renovasi Rapi")
		earlier := a.invite(owner.access, dewiEmail, "viewer")
		before := open(a, owner)
		var second string
		a.outbox.next = func(m message) error {
			second = inviteLink.FindStringSubmatch(m.text)[1]
			return broken
		}
		admin := map[string]string{"email": dewiEmail, "role": "admin"}
		assert.Equal(t, http.StatusServiceUnavailable, a.post(invitesPath, owner.access, admin).Code)
		assert.Equal(t, before, open(a, owner), "the earlier one is back")
		assert.Equal(t, []string{`invite.revoked {"role": "admin", "reason": "not_sent"}`, `invite.restored {"role": "viewer"}`}, a.actions()[3:])
		assert.Equal(t, http.StatusNotFound, a.accept(second, newAccount("Dewi Lestari")).Code)
		a.signedIn(a.accept(earlier.token, newAccount("Dewi Lestari")))
		assert.Equal(t, "viewer", a.role(dewiEmail))
	})

	t.Run("sent again while its first sender is removed", func(t *testing.T) {
		t.Parallel()
		a := newTestAPI(t)
		owner := a.register(ownerEmail, "Renovasi Rapi")
		budi := a.addMember(ownerEmail, "budi@renovasirapi.id", "admin")
		earlier := a.invite(budi.access, dewiEmail, "admin")
		a.outbox.next = func(message) error {
			a.must(http.StatusNoContent, a.removeMember(owner.access, "budi@renovasirapi.id"))
			return broken
		}
		assert.Equal(t, http.StatusServiceUnavailable, a.post(invitesPath, owner.access, body).Code)
		assert.Empty(t, open(a, owner))
		assert.Equal(t, http.StatusNotFound, a.accept(earlier.token, newAccount("Dewi Lestari")).Code)
	})
}
