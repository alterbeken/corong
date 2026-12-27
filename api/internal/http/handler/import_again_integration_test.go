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

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const againHeader = "external_id,created_at,contact_name,source,contacted_at,won_at,value_idr\n"

// leadIDs are those of one import, as the list of leads finds them.
func (a *testAPI) leadIDs(access, importID string) []string {
	a.t.Helper()
	var ids []string
	for _, item := range a.must(http.StatusOK, a.get(leadsPath+"?import_id="+importID, access))["items"].([]any) {
		ids = append(ids, item.(map[string]any)["id"].(string))
	}
	return ids
}

func (a *testAPI) deleteLead(access, id string) {
	a.t.Helper()
	require.Equal(a.t, http.StatusNoContent, a.do(http.MethodDelete, leadsPath+"/"+id, nil, withAccess(access)).Code)
}

func TestPostgresImportAgainOnceItsLeadsAreGone(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	a.newLead(s.access, source, map[string]any{"external_id": "LAMA-1", "contact_name": "Sudah lama"})
	file := csvFile{"prospek.csv", againHeader + strings.Join([]string{
		"WEB-1,2026-01-05 10:00,Agus,Website,2026-01-05 11:00,2026-01-09 09:00,1.500.000",
		"WEB-2,2026-01-06 10:00,Bambang,Website,,,",
		",2026-01-07 10:00,Citra,Website,2026-01-07 10:30,,",
		",2026-01-07 10:00,Citra,Website,2026-01-07 10:30,,",
		"LAMA-1,2026-01-08 10:00,Sudah ada,Website,,,",
		"WEB-3,2026-01-09 10:00,Dewi,Radio,,,",
	}, "\n")}
	// Everything the reports and the list are made of, without the ids of the rows.
	content := func() []string {
		return a.texts(`SELECT concat_ws('|', l.external_id, l.contact_name, l.current_stage, l.created_at, l.first_contacted_at,
			l.closed_at, l.value_idr, (SELECT string_agg(e.stage_to || e.occurred_at, ',' ORDER BY e.occurred_at, e.id)
			FROM lead_events e WHERE e.lead_id = l.id)) FROM leads l ORDER BY 1`)
	}
	refused := func(job map[string]any, left int) {
		t.Helper()
		for _, query := range []string{"", "?dry_run=true"} {
			body := a.must(http.StatusConflict, a.post(importsPath+query, s.access, file))
			assert.Equal(t, map[string]any{"import_id": job["id"], "leads_left": float64(left)}, body["imported_file"], query)
		}
	}
	counts := func(job map[string]any) string {
		return fmt.Sprint(job["total_rows"], job["ok_rows"], job["duplicate_rows"], job["error_rows"])
	}

	first := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Equal(t, "6 4 1 1", counts(first))
	before := content()
	require.Len(t, before, 5)
	refused(first, 4)

	ids := a.leadIDs(s.access, first["id"].(string))
	require.Len(t, ids, 4)
	for i, id := range ids {
		refused(first, 4-i)
		a.deleteLead(s.access, id)
	}
	require.Equal(t, 1, a.count("SELECT count(*) FROM leads"), "the one that was there before")

	assert.Equal(t, "6 4 1 1", counts(a.must(http.StatusOK, a.post(importsPath+"?dry_run=true", s.access, file))))
	assert.Equal(t, first, a.must(http.StatusOK, a.get(importsPath+"/"+first["id"].(string), s.access)))
	assert.Equal(t, 1, a.count("SELECT count(*) FROM import_jobs"), "a preview changes nothing")

	second := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Equal(t, "6 4 1 1", counts(second))
	assert.Equal(t, before, content())
	assert.NotEqual(t, first["id"], second["id"])
	refused(second, 4)

	assert.Equal(t, first, a.must(http.StatusOK, a.get(importsPath+"/"+first["id"].(string), s.access)), "the old link still works")
	assert.Empty(t, a.leadIDs(s.access, first["id"].(string)))
	assert.Len(t, a.leadIDs(s.access, second["id"].(string)), 4)

	// And once more, because now there are two earlier imports.
	for _, id := range a.leadIDs(s.access, second["id"].(string)) {
		a.deleteLead(s.access, id)
	}
	refused(a.must(http.StatusCreated, a.post(importsPath, s.access, file)), 4)
	assert.Equal(t, before, content())
	assert.Equal(t, 3, a.count("SELECT count(DISTINCT file_hash) FROM import_jobs"))
}

func TestPostgresImportAgainInAnotherOrganization(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	sari, budi := a.register("sari@renovasirapi.id", "Renovasi Rapi"), a.register("budi@biliar88.id", "Biliar 88")
	a.newSource(sari.access, "Website")
	a.newSource(budi.access, "Website")
	file := csvFile{"prospek.csv", againHeader + "WEB-1,2026-01-05,Agus,Website,,,\n"}

	theirs := a.must(http.StatusCreated, a.post(importsPath, budi.access, file))
	own := a.must(http.StatusCreated, a.post(importsPath, sari.access, file))
	a.deleteLead(sari.access, a.leadIDs(sari.access, own["id"].(string))[0])
	a.must(http.StatusCreated, a.post(importsPath, sari.access, file))

	body := a.must(http.StatusConflict, a.post(importsPath, budi.access, file))
	assert.Equal(t, theirs["id"], body["imported_file"].(map[string]any)["import_id"])
	viewer := a.addMember("sari@renovasirapi.id", "lihat@renovasirapi.id", "viewer")
	assert.NotContains(t, a.must(http.StatusForbidden, a.post(importsPath, viewer.access, file)), "imported_file")
}

// Two uploads of one file at the same moment, new or after its leads were deleted. The
// rows have no external_id, so only the file can tell that they are the same.
func TestPostgresImportSameFileAtOnce(t *testing.T) {
	t.Parallel()
	for _, again := range []bool{false, true} {
		t.Run(fmt.Sprintf("again %t", again), func(t *testing.T) {
			t.Parallel()
			a := newTestAPI(t)
			s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
			a.newSource(s.access, "Website")
			file := csvFile{"prospek.csv", againHeader + ",2026-01-05,Agus,Website,,,\n,2026-01-06,Bambang,Website,,,\n"}
			if again {
				old := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
				for _, id := range a.leadIDs(s.access, old["id"].(string)) {
					a.deleteLead(s.access, id)
				}
			}

			// New leads need their source to stay, so this holds the uploads up halfway.
			lock, err := a.pool.Begin(t.Context())
			require.NoError(t, err)
			t.Cleanup(func() { _ = lock.Rollback(context.WithoutCancel(t.Context())) })
			_, err = lock.Exec(t.Context(), "SELECT 1 FROM sources FOR UPDATE")
			require.NoError(t, err)
			answers := make(chan *httptest.ResponseRecorder, 2)
			for range 2 {
				go func() { answers <- a.post(importsPath, s.access, file) }()
			}
			require.Eventually(t, func() bool {
				return a.count("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'") == 2
			}, 20*time.Second, 50*time.Millisecond)
			require.NoError(t, lock.Rollback(t.Context()))

			added, refused := <-answers, <-answers
			if added.Code != http.StatusCreated {
				added, refused = refused, added
			}
			job := a.must(http.StatusCreated, added)
			body := a.must(http.StatusConflict, refused)
			assert.Equal(t, map[string]any{"import_id": job["id"], "leads_left": 2.0}, body["imported_file"])
			assert.Equal(t, 2, a.count("SELECT count(*) FROM leads"))
		})
	}
}

// If the import that took the file over fails, the file is still free.
func TestPostgresImportAgainThatFails(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.imports.Timeout = 5 * time.Second })
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", againHeader + "WEB-1,2026-01-05,Agus,Website,,,\n"}
	old := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	a.deleteLead(s.access, a.leadIDs(s.access, old["id"].(string))[0])
	hash := a.texts("SELECT file_hash::text FROM import_jobs")

	lock, err := a.pool.Begin(t.Context())
	require.NoError(t, err)
	t.Cleanup(func() { _ = lock.Rollback(context.WithoutCancel(t.Context())) })
	_, err = lock.Exec(t.Context(), "LOCK TABLE leads")
	require.NoError(t, err)
	assert.Equal(t, []string{"file took_too_long"}, a.fieldCodes(a.post(importsPath, s.access, file)))
	require.NoError(t, lock.Rollback(t.Context()))

	assert.Equal(t, hash, a.texts("SELECT file_hash::text FROM import_jobs"), "nothing was saved")
	a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Equal(t, 1, a.count("SELECT count(*) FROM leads"))
}

func TestPostgresImportNamesWhatIsMissing(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	const header = "created_at,contact_name,source,partner\n"
	file := csvFile{"prospek.csv", header + strings.Join([]string{
		"2026-01-05,Agus,WhatsApp,Tukang Pak Darma",
		"2026-01-06,Bambang, whatsapp ,",
		"kemarin,Citra,Iklan Instagram,TUKANG PAK DARMA",
		"2026-01-07,Dewi,,",
	}, "\n")}
	missing := func(file csvFile) (sources, partners any) {
		t.Helper()
		notices := a.must(http.StatusOK, a.post(importsPath+"?dry_run=true", s.access, file))["notices"].(map[string]any)
		return notices["unknown_sources"], notices["unknown_partners"]
	}
	names := func(total int, names ...any) map[string]any {
		return map[string]any{"names": append([]any{}, names...), "total": float64(total)}
	}

	sources, partners := missing(file)
	assert.Equal(t, names(2, "WhatsApp", "Iklan Instagram"), sources)
	assert.Equal(t, names(1, "Tukang Pak Darma"), partners)
	assert.Zero(t, a.count("SELECT count(*) FROM sources")+a.count("SELECT count(*) FROM partners"), "a preview adds none")
	a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Zero(t, a.count("SELECT count(*) FROM sources")+a.count("SELECT count(*) FROM partners"), "nor does an import")

	a.newSource(s.access, "WhatsApp")
	sources, _ = missing(file)
	assert.Equal(t, names(1, "Iklan Instagram"), sources)
	a.newSource(s.access, "Iklan Instagram")
	a.newPartner(s.access, "tukang pak darma")
	sources, partners = missing(file)
	assert.Equal(t, names(0), sources)
	assert.Equal(t, names(0), partners)
	assert.EqualValues(t, 2, a.must(http.StatusCreated, a.post(importsPath, s.access, file))["ok_rows"])

	var rows strings.Builder
	for i := range 30 {
		fmt.Fprintf(&rows, "2026-01-05,Agus,%s,\n", strings.Repeat("x", 90)+uuid.NewString()[:8]+fmt.Sprint(i))
	}
	sources, _ = missing(csvFile{"banyak.csv", header + rows.String()})
	many := sources.(map[string]any)
	assert.EqualValues(t, 30, many["total"])
	require.Len(t, many["names"], 20)
	assert.Equal(t, strings.Repeat("x", 80)+"…", many["names"].([]any)[0])
}
