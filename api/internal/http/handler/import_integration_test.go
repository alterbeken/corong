//go:build integration

package handler

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPostgresImport(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	a.newPartner(s.access, "Tukang Pak Darma")
	a.newLead(s.access, source, map[string]any{"external_id": "WEB-1"})

	file := csvFile{`C:\Users\sari\prospek.csv`, strings.Join([]string{
		"external_id,created_at,contact_name,contact_phone,source,partner,value_idr,contacted_at,won_at",
		"WEB-1,2026-01-05,Sudah ada,,Website,,,,",
		"WEB-2,2026-01-05 10:00,Wahyu Prasetyo,0812-3456-7890,website,tukang pak darma,1.275.000,2026-01-05 10:47,2026-01-09 16:20",
		"WEB-2,2026-01-06,Dua kali di berkas,,Website,,,,",
		"WEB-3,2026-01-07,,0812,Radio,,1.5,,",
		"WEB-4,kemarin,Rizal,,Website,,,,",
	}, "\n")}
	const outcome = "5 rows, 1 ok, 2 duplicate, 2 failed"
	summary := func(job map[string]any) string {
		return fmt.Sprintf("%v rows, %v ok, %v duplicate, %v failed", job["total_rows"], job["ok_rows"], job["duplicate_rows"], job["error_rows"])
	}
	problems := func(job map[string]any) []string {
		var list []string
		for _, e := range job["errors"].([]any) {
			p := e.(map[string]any)
			list = append(list, fmt.Sprintf("%v %v %v", p["row"], p["field"], p["code"]))
		}
		return list
	}

	preview := a.must(http.StatusOK, a.post(importsPath+"?dry_run=true", s.access, file))
	assert.Equal(t, "preview", preview["status"])
	assert.Equal(t, outcome, summary(preview))
	assert.NotContains(t, preview, "id")
	require.Equal(t, 1, a.count("SELECT count(*) FROM leads"), "a preview saves nothing")
	require.Zero(t, a.count("SELECT count(*) FROM import_jobs"))

	job := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Equal(t, "completed", job["status"])
	assert.Equal(t, outcome, summary(job), "the same as the preview said")
	assert.Equal(t, "prospek.csv", job["filename"])
	assert.Equal(t, []string{
		"5 value_idr invalid_amount", "5 contact_name required", "5 contact_phone invalid_phone", "5 source unknown_source",
		"6 created_at invalid_time",
	}, problems(job))
	assert.Equal(t, job, a.must(http.StatusOK, a.get(importsPath+"/"+job["id"].(string), s.access)))

	// 10.00 in Jakarta is 03.00 UTC.
	assert.Equal(t, 1, a.count(`SELECT count(*) FROM leads WHERE external_id = 'WEB-2' AND contact_name = 'Wahyu Prasetyo'
		AND value_idr = 1275000 AND current_stage = 'won' AND partner_id IS NOT NULL
		AND created_at = '2026-01-05T03:00:00Z' AND first_contacted_at = '2026-01-05T03:47:00Z' AND closed_at = '2026-01-09T09:20:00Z'`))

	assert.Equal(t, http.StatusConflict, a.post(importsPath, s.access, file).Code, "the same file again")
	assert.Equal(t, 2, a.count("SELECT count(*) FROM leads"))
}

func TestPostgresImportAfterFixingTheSource(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	file := csvFile{"prospek.csv", "created_at,contact_name,source\n2026-01-05,Wahyu,Website\n"}

	assert.EqualValues(t, 1, a.must(http.StatusCreated, a.post(importsPath, s.access, file))["error_rows"])
	a.newSource(s.access, "Website")
	assert.EqualValues(t, 1, a.must(http.StatusCreated, a.post(importsPath, s.access, file))["ok_rows"],
		"a file that added nothing can be sent again")
}

func TestPostgresImportLimits(t *testing.T) {
	t.Parallel()
	const maxRows = 1_001
	a := newTestAPI(t, func(s *testSettings) { s.imports.MaxRows = maxRows })
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	const header = "created_at,contact_name,source\n"

	assert.Equal(t, []string{"file too_large"}, a.fieldCodes(a.post(importsPath, s.access, csvFile{"besar.csv", header + strings.Repeat("x", 10<<20)})))
	assert.Equal(t, []string{"source missing_column"}, a.fieldCodes(a.post(importsPath, s.access, csvFile{"salah.csv", "created_at,contact_name\n"})))
	assert.Equal(t, http.StatusUnsupportedMediaType, a.post(importsPath, s.access, map[string]any{"file": "x"}).Code)

	const row = "2026-01-05,Wahyu,Website\n"
	assert.Equal(t, []string{"file too_many_rows"}, a.fieldCodes(a.post(importsPath, s.access, csvFile{"lebih.csv", header + strings.Repeat(row, maxRows+1)})))
	full := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"penuh.csv", header + strings.Repeat(row, maxRows)}))
	assert.EqualValues(t, maxRows, full["ok_rows"])
	assert.Equal(t, maxRows, a.count("SELECT count(*) FROM lead_events"))

	wrong := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"keliru.csv", header + strings.Repeat("2026-01-05,Wahyu,Radio\n", maxRows)}))
	assert.EqualValues(t, maxRows, wrong["error_rows"])
	assert.Len(t, wrong["errors"], 1_000)
	assert.Equal(t, true, wrong["errors_truncated"])
}

func TestPostgresImportTimeout(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.imports.Timeout = 200 * time.Millisecond })
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")

	// Imports add leads and previews look for known ones, so with this lock none of
	// them can finish, however fast the machine is.
	lock, err := a.pool.Begin(t.Context())
	require.NoError(t, err)
	// Closing the pool waits for this connection, also when the test fails.
	t.Cleanup(func() { _ = lock.Rollback(context.WithoutCancel(t.Context())) })
	_, err = lock.Exec(t.Context(), "LOCK TABLE leads")
	require.NoError(t, err)

	// One after the other, and more than may run at once. If one of them kept its
	// place, a later one would get a 503.
	for name, path := range map[string]string{
		"satu": importsPath, "dua": importsPath, "tiga": importsPath, "pratinjau": importsPath + "?dry_run=true",
	} {
		answer := make(chan *httptest.ResponseRecorder, 1)
		go func() {
			answer <- a.post(path, s.access, csvFile{name + ".csv", "created_at,contact_name,source\n2026-01-05,Wahyu,Website\n"})
		}()
		select {
		case got := <-answer:
			assert.Equal(t, []string{"file took_too_long"}, a.fieldCodes(got), name)
		case <-time.After(30 * time.Second):
			require.Fail(t, "the import does not stop", name)
		}
	}

	require.NoError(t, lock.Rollback(t.Context()))
	assert.Zero(t, a.count("SELECT count(*) FROM leads"))
	assert.Zero(t, a.count("SELECT count(*) FROM import_jobs"))
}

func TestPostgresImportsAtOnce(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	other := a.register("budi@biliar88.id", "Biliar 88")
	file := func(name string) csvFile {
		return csvFile{name + ".csv", "created_at,contact_name,source\n2026-01-05," + name + ",Website\n"}
	}

	// New leads need their source to stay, so this lock holds imports up halfway.
	lock, err := a.pool.Begin(t.Context())
	require.NoError(t, err)
	// Closing the pool waits for this connection, also when the test fails.
	t.Cleanup(func() { _ = lock.Rollback(context.WithoutCancel(t.Context())) })
	_, err = lock.Exec(t.Context(), "SELECT 1 FROM sources FOR UPDATE")
	require.NoError(t, err)
	codes := make(chan int, 2)
	for _, name := range []string{"satu", "dua"} {
		go func() { codes <- a.post(importsPath, s.access, file(name)).Code }()
	}
	require.Eventually(t, func() bool {
		return a.count("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'") == 2
	}, 20*time.Second, 50*time.Millisecond)

	for name, refused := range map[string]*httptest.ResponseRecorder{
		"a third import":            a.post(importsPath, s.access, file("tiga")),
		"a preview":                 a.post(importsPath+"?dry_run=true", s.access, file("tiga")),
		"from another organization": a.post(importsPath, other.access, file("tiga")),
	} {
		assert.Equal(t, http.StatusServiceUnavailable, refused.Code, name)
		assert.Equal(t, "10", refused.Header().Get("Retry-After"), name)
		assert.Equal(t, "application/problem+json", refused.Header().Get("Content-Type"), name)
	}
	assert.Equal(t, http.StatusOK, a.get(leadsPath, s.access).Code, "everything else still works")

	require.NoError(t, lock.Rollback(t.Context()))
	assert.Equal(t, []int{http.StatusCreated, http.StatusCreated}, []int{<-codes, <-codes})
	for _, name := range []string{"tiga", "empat", "lima"} {
		assert.Equal(t, http.StatusCreated, a.post(importsPath, s.access, file(name)).Code, "places are free again")
	}
	assert.Equal(t, 5, a.count("SELECT count(*) FROM leads"))
}

// slowUpload sends the start of a file and nothing more until it is closed.
func (a *testAPI) slowUpload(access string) (finish func() *httptest.ResponseRecorder) {
	a.t.Helper()
	body, writer := io.Pipe()
	form := multipart.NewWriter(writer)
	req := httptest.NewRequestWithContext(a.t.Context(), http.MethodPost, importsPath+"?dry_run=true", body)
	req.Header.Set("Content-Type", form.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+access)

	rec := httptest.NewRecorder()
	answered := make(chan struct{})
	go func() {
		defer close(answered)
		a.router.ServeHTTP(rec, req)
	}()
	part, err := form.CreateFormFile("file", "lambat.csv")
	require.NoError(a.t, err)
	// A pipe has no buffer: once this is written, the API is reading the file.
	_, err = io.WriteString(part, "created_at,contact_name,source\n")
	require.NoError(a.t, err)
	return func() *httptest.ResponseRecorder {
		// Fails if the API did not wait for the end of the file.
		_, err := io.WriteString(part, "2026-01-05,Wahyu,Website\n")
		assert.NoError(a.t, err)
		assert.NoError(a.t, form.Close())
		assert.NoError(a.t, writer.Close())
		<-answered
		return rec
	}
}

func TestPostgresUploadsAtOnce(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.imports.MaxUploads = 4 })
	sari := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	budi := a.register("budi@biliar88.id", "Biliar 88")
	dewi := a.register("dewi@kliniksehat.id", "Klinik Sehat")
	for _, s := range []signIn{sari, budi, dewi} {
		a.newSource(s.access, "Website")
	}
	refused := func(access string) {
		t.Helper()
		rec := a.slowUpload(access)()
		a.must(http.StatusServiceUnavailable, rec)
		assert.Equal(t, "10", rec.Header().Get("Retry-After"))
	}

	first, second := a.slowUpload(sari.access), a.slowUpload(sari.access)
	refused(sari.access)
	third, fourth := a.slowUpload(budi.access), a.slowUpload(budi.access)
	refused(dewi.access)

	// One at a time, because only two may run at once after that.
	for _, finish := range []func() *httptest.ResponseRecorder{first, third} {
		assert.EqualValues(t, 1, a.must(http.StatusOK, finish())["ok_rows"])
	}
	a.must(http.StatusOK, a.slowUpload(dewi.access)())
	a.must(http.StatusOK, a.slowUpload(sari.access)())
	for _, finish := range []func() *httptest.ResponseRecorder{second, fourth} {
		a.must(http.StatusOK, finish())
	}
}

// cutOff is the body of a client that goes away: the start of it, then an error.
type cutOff struct {
	io.Reader
	leave context.CancelFunc
}

func (c cutOff) Read(p []byte) (int, error) {
	n, err := c.Reader.Read(p)
	if errors.Is(err, io.EOF) {
		c.leave()
		err = io.ErrUnexpectedEOF
	}
	return n, err
}

func TestPostgresFailedUploadsGiveTheirPlaceBack(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.imports.MaxUploads, s.imports.MaxRunning = 1, 1 })
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	const boundary = "batas"
	const start = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.csv\"\r\n\r\n"
	send := func(ctx context.Context, body io.Reader) *httptest.ResponseRecorder {
		req := httptest.NewRequestWithContext(ctx, http.MethodPost, importsPath, body)
		req.Header.Set("Content-Type", "multipart/form-data; boundary="+boundary)
		req.Header.Set("Authorization", "Bearer "+s.access)
		rec := httptest.NewRecorder()
		a.router.ServeHTTP(rec, req)
		return rec
	}
	free := func(after string) {
		t.Helper()
		file := csvFile{"baik.csv", "created_at,contact_name,source\n2026-01-05,Wahyu,Website\n"}
		require.Equal(t, http.StatusOK, a.post(importsPath+"?dry_run=true", s.access, file).Code, after)
	}

	for name, body := range map[string]string{
		"another part": "--" + boundary + "\r\nContent-Disposition: form-data; name=\"catatan\"\r\n\r\nhalo\r\n--" + boundary + "--\r\n",
		"no parts":     "--" + boundary + "--\r\n",
	} {
		assert.Equal(t, []string{"file required"}, a.fieldCodes(send(t.Context(), strings.NewReader(body))), name)
		free(name)
	}
	assert.Equal(t, []string{"file too_large"}, a.fieldCodes(send(t.Context(), strings.NewReader(start+strings.Repeat("x", 11<<20)))))
	free("too large")
	assert.Equal(t, http.StatusUnprocessableEntity, a.post(importsPath, s.access, csvFile{"kosong.csv", ""}).Code)
	free("an empty file")

	for name, body := range map[string]string{
		"before the file": "--" + boundary, "in the file": start + "created_at,contact_name,source\n2026-01-05,Wahyu,Website\n",
	} {
		ctx, leave := context.WithCancel(t.Context())
		assert.GreaterOrEqual(t, send(ctx, cutOff{strings.NewReader(body), leave}).Code, 400, name)
		free(name)
	}
	assert.Zero(t, a.count("SELECT count(*) FROM leads"), "half a file adds nothing")
}

// Only the timeout is a reason to split the file.
func TestPostgresImportStoppedForAnotherReason(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.imports.MaxRunning = 1 })
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", "created_at,contact_name,source\n2026-01-05,Wahyu,Website\n"}
	const waiting = "FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"

	lock, err := a.pool.Begin(t.Context())
	require.NoError(t, err)
	// Closing the pool waits for this connection, also when the test fails.
	t.Cleanup(func() { _ = lock.Rollback(context.WithoutCancel(t.Context())) })
	_, err = lock.Exec(t.Context(), "LOCK TABLE leads")
	require.NoError(t, err)

	ctx, leave := context.WithCancel(t.Context())
	defer leave()
	// In this order, because the database goes on waiting after the client left.
	for _, reason := range []struct {
		name string
		stop func()
	}{
		{"the database stops it", func() { a.count("SELECT count(pg_cancel_backend(pid)) " + waiting) }},
		{"the connection is lost", func() { a.count("SELECT count(pg_terminate_backend(pid)) " + waiting) }},
		{"the client leaves", leave},
	} {
		name, answer := reason.name, make(chan *httptest.ResponseRecorder, 1)
		go func() {
			answer <- a.do(http.MethodPost, importsPath, file, withAccess(s.access), func(r *http.Request) {
				if name == "the client leaves" {
					*r = *r.WithContext(ctx)
				}
			})
		}()
		require.Eventually(t, func() bool { return a.count("SELECT count(*) "+waiting) == 1 }, 20*time.Second, 50*time.Millisecond, name)
		reason.stop()
		select {
		case rec := <-answer:
			assert.Equal(t, http.StatusInternalServerError, rec.Code, name)
			assert.NotContains(t, rec.Body.String(), "took_too_long", name)
		case <-time.After(30 * time.Second):
			require.Fail(t, "the import does not stop", name)
		}
	}

	require.NoError(t, lock.Rollback(t.Context()))
	assert.Zero(t, a.count("SELECT count(*) FROM leads"))
	assert.Equal(t, http.StatusCreated, a.post(importsPath, s.access, file).Code, "the place is free and the file still new")
}

func TestPostgresUploadOnASlowConnection(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.imports.MaxUploads = 1 })
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	srv := httptest.NewUnstartedServer(a.router)
	srv.Config.ReadTimeout = time.Second
	srv.Start()
	t.Cleanup(srv.Close)

	body, writer := io.Pipe()
	t.Cleanup(func() { _ = writer.Close() })
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, srv.URL+importsPath, body)
	require.NoError(t, err)
	req.Header.Set("Content-Type", "multipart/form-data; boundary=batas")
	req.Header.Set("Authorization", "Bearer "+s.access)
	go func() {
		_, _ = io.WriteString(writer, "--batas\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.csv\"\r\n\r\ncreated_at,")
	}()
	res, err := srv.Client().Do(req)
	require.NoError(t, err)
	defer func() { _ = res.Body.Close() }()
	answer, err := io.ReadAll(res.Body)
	require.NoError(t, err)
	assert.Equal(t, http.StatusUnprocessableEntity, res.StatusCode)
	assert.Contains(t, string(answer), "took_too_long", "there was a file, it only came too slowly")

	file := csvFile{"prospek.csv", "created_at,contact_name,source\n2026-01-05,Wahyu,Website\n"}
	assert.Equal(t, http.StatusCreated, a.post(importsPath, s.access, file).Code, "its place is free again")
}

func TestPostgresImportTemplate(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	rec := a.get(importsPath+"/template.csv", s.access)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "text/csv", rec.Header().Get("Content-Type"))
	assert.Equal(t, []string{"file no_rows"}, a.fieldCodes(a.post(importsPath, s.access, csvFile{"template.csv", rec.Body.String()})),
		"its header is accepted")
}
