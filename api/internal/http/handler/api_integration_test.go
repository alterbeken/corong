//go:build integration

package handler

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"maps"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/platform"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/service"
	"github.com/alterbeken/corong/api/internal/testdb"
)

const (
	sourcesPath  = "/api/v1/sources"
	partnersPath = "/api/v1/partners"
	leadsPath    = "/api/v1/leads"
	keysPath     = "/api/v1/org/api-keys"
	ingestPath   = "/api/v1/ingest/leads"
	importsPath  = "/api/v1/imports"
)

const testPassword = "kopi tubruk pagi" //nolint:gosec // only used against throwaway databases

// testAPI is the whole server on a real database, with a clock tests can move.
type testAPI struct {
	t      *testing.T
	pool   *pgxpool.Pool
	router http.Handler
	now    time.Time
	logs   bytes.Buffer
	outbox *outbox
}

// testSettings are what a deployment can set. Tests run into no limit unless
// they lower one.
type testSettings struct {
	imports service.ImportsConfig
	rates   middleware.RateLimits
	proxies middleware.Proxies

	maxExportRows int

	maxIngests int
	maxHashes  int
	hashWait   time.Duration

	registrationClosed bool
	noMail             bool
}

func newTestAPI(t *testing.T, opts ...func(*testSettings)) *testAPI {
	a := &testAPI{t: t, pool: testdb.New(t), outbox: &outbox{}, now: time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)}
	clock := func() time.Time { return a.now }
	store := repo.NewStore(a.pool)
	timezones, err := store.Timezones(t.Context())
	require.NoError(t, err)
	logger := slog.New(slog.NewTextHandler(&a.logs, nil))
	leads := service.LeadsConfig{Store: store, Secret: []byte(strings.Repeat("d", 32)), Now: clock, NewID: platform.NewID}
	settings := testSettings{
		imports: service.ImportsConfig{LeadsConfig: leads, MaxRows: 20_000, MaxRunning: 2, MaxUploads: 8, Timeout: 50 * time.Second},
		rates:   middleware.RateLimits{SignIn: 10_000, Refresh: 10_000, Ingest: 10_000, User: 10_000, Invite: 10_000, Export: 10_000},

		maxExportRows: 20_000,

		maxIngests: 32,
		maxHashes:  4,
		// The tests run side by side, and hashing is slow with the race detector.
		hashWait: time.Minute,
	}
	for _, opt := range opts {
		opt(&settings)
	}
	leads.MaxExportRows = settings.maxExportRows
	authService := service.NewAuth(service.AuthConfig{
		Store:  store,
		Tokens: auth.NewAccessTokens([]byte(strings.Repeat("k", 32)), clock),
		Logger: logger,
		Now:    clock,
		NewID:  platform.NewID,

		MaxHashes: settings.maxHashes,
		HashWait:  settings.hashWait,

		RegistrationClosed: settings.registrationClosed,
	})
	limits := middleware.NewLimits(settings.rates, settings.proxies, clock, logger)
	router, err := NewRouter(Deps{
		Logger: logger,
		DB:     a.pool,
		Auth:   authService,
		Orgs: service.NewOrganizations(service.OrganizationsConfig{
			Store: store, Timezones: timezones, Now: clock, NewID: platform.NewID,
		}),
		Invites: service.NewInvites(service.InvitesConfig{
			Store: store, Auth: authService, Mailer: a.outbox, AppURL: testAppURL, TakeRecipient: limits.TakeRecipient,
			NoMail: settings.noMail, Logger: logger, Now: clock, NewID: platform.NewID,
		}),
		Reference: service.NewReference(store, clock, platform.NewID),
		Leads:     service.NewLeads(leads),
		Ingestion: service.NewIngestion(leads),
		Imports:   service.NewImports(settings.imports),
		Analytics: service.NewAnalytics(store, clock),
		Limits:    limits,

		MaxIngests: settings.maxIngests,
	})
	require.NoError(t, err)
	a.router = router
	return a
}

type requestOption func(*http.Request)

// csvFile is sent as an upload, any other body as JSON.
type csvFile struct{ name, content string }

func (a *testAPI) do(method, path string, body any, opts ...requestOption) *httptest.ResponseRecorder {
	a.t.Helper()
	var reader io.Reader
	contentType := "application/json"
	if file, ok := body.(csvFile); ok {
		var form bytes.Buffer
		w := multipart.NewWriter(&form)
		part, err := w.CreateFormFile("file", file.name)
		require.NoError(a.t, err)
		_, err = io.WriteString(part, file.content)
		require.NoError(a.t, err)
		require.NoError(a.t, w.Close())
		reader, contentType = &form, w.FormDataContentType()
	} else if body != nil {
		b, err := json.Marshal(body)
		require.NoError(a.t, err)
		reader = strings.NewReader(string(b))
	}
	req := httptest.NewRequestWithContext(a.t.Context(), method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", contentType)
	}
	for _, opt := range opts {
		opt(req)
	}
	rec := httptest.NewRecorder()
	a.router.ServeHTTP(rec, req)
	return rec
}

type signIn struct {
	access  string
	refresh *http.Cookie
}

func (a *testAPI) signedIn(rec *httptest.ResponseRecorder) signIn {
	a.t.Helper()
	require.Less(a.t, rec.Code, 300, rec.Body.String())
	cookies := rec.Result().Cookies()
	require.Len(a.t, cookies, 1)
	return signIn{access: decode(a.t, rec)["access_token"].(string), refresh: cookies[0]}
}

func registration(email, organization string) map[string]string {
	return map[string]string{
		"email": email, "password": testPassword, "display_name": "Sari Wulandari", "organization_name": organization,
	}
}

func (a *testAPI) register(email, organization string) signIn {
	a.t.Helper()
	return a.signedIn(a.do(http.MethodPost, "/api/v1/auth/register", registration(email, organization)))
}

func (a *testAPI) login(email, password string) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodPost, "/api/v1/auth/login", map[string]string{"email": email, "password": password})
}

func (a *testAPI) count(sql string, args ...any) int {
	a.t.Helper()
	var n int
	require.NoError(a.t, a.pool.QueryRow(a.t.Context(), sql, args...).Scan(&n))
	return n
}

func withRefresh(c *http.Cookie) requestOption {
	return func(r *http.Request) {
		r.Header.Set("X-Corong-Client", "web")
		r.AddCookie(c)
	}
}

func (a *testAPI) refresh(c *http.Cookie) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodPost, "/api/v1/auth/refresh", nil, withRefresh(c))
}

func withAccess(token string) requestOption {
	return func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+token) }
}

// must decodes a response that has to have this status.
func (a *testAPI) must(status int, rec *httptest.ResponseRecorder) map[string]any {
	a.t.Helper()
	require.Equal(a.t, status, rec.Code, rec.Body.String())
	if rec.Body.Len() == 0 {
		return nil
	}
	return decode(a.t, rec)
}

// fieldCodes lists the rejected fields of a 422 as "field code".
func (a *testAPI) fieldCodes(rec *httptest.ResponseRecorder) []string {
	a.t.Helper()
	var codes []string
	for _, e := range a.must(http.StatusUnprocessableEntity, rec)["errors"].([]any) {
		field := e.(map[string]any)
		codes = append(codes, field["field"].(string)+" "+field["code"].(string))
	}
	return codes
}

func (a *testAPI) post(path, access string, body any) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodPost, path, body, withAccess(access))
}

func (a *testAPI) newSource(access, name string) string {
	a.t.Helper()
	return a.must(http.StatusCreated, a.post(sourcesPath, access, map[string]any{"name": name, "kind": "website"}))["id"].(string)
}

func (a *testAPI) newPartner(access, name string) string {
	a.t.Helper()
	return a.must(http.StatusCreated, a.post(partnersPath, access, map[string]any{"name": name}))["id"].(string)
}

// newLead returns the ID of a lead created with these fields on top of a name.
func (a *testAPI) newLead(access, sourceID string, fields map[string]any) string {
	a.t.Helper()
	body := map[string]any{"contact_name": "Wahyu Prasetyo", "source_id": sourceID}
	maps.Copy(body, fields)
	return a.must(http.StatusCreated, a.post(leadsPath, access, body))["lead"].(map[string]any)["id"].(string)
}

type apiKey struct{ id, key, secret string }

func (a *testAPI) newKey(access string, requireSignature bool) apiKey {
	a.t.Helper()
	body := a.must(http.StatusCreated, a.post(keysPath, access, map[string]any{"name": "Formulir situs", "require_signature": requireSignature}))
	return apiKey{body["api_key"].(map[string]any)["id"].(string), body["key"].(string), body["signing_secret"].(string)}
}

func (a *testAPI) get(path, accessToken string) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodGet, path, nil, withAccess(accessToken))
}
