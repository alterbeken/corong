//go:build integration

package handler

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/service"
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
	a := newTestAPI(t, func(c *service.ImportsConfig) { c.MaxRows = maxRows })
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
	a := newTestAPI(t, func(c *service.ImportsConfig) { c.Timeout = 200 * time.Millisecond })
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
		code := make(chan int, 1)
		go func() {
			code <- a.post(path, s.access, csvFile{name + ".csv", "created_at,contact_name,source\n2026-01-05,Wahyu,Website\n"}).Code
		}()
		select {
		case got := <-code:
			assert.Equal(t, http.StatusInternalServerError, got, name)
		case <-time.After(30 * time.Second):
			require.Fail(t, "the import does not stop", name)
		}
	}
	assert.Equal(t, 4, strings.Count(a.logs.String(), context.DeadlineExceeded.Error()), a.logs.String())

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
