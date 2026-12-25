//go:build integration

package handler

import (
	"context"
	"errors"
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
}

type message struct{ to, subject, text string }

func (o *outbox) Send(_ context.Context, to, subject, text string) error {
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
	assert.Contains(t, mail.text, "Sari Wulandari (sari@renovasirapi.id) mengundang Anda ke Renovasi Rapi di Corong, sebagai admin.")
	assert.Equal(t, a.now.AddDate(0, 0, 7).Format(time.RFC3339), created["expires_at"])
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
