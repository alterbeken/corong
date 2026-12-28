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

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	lockWaits = "FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"
	dryRun    = importsPath + "?dry_run=true"
)

// countsOf an import or a preview: added, already there and wrong.
func countsOf(job fields) []any {
	return []any{job["ok_rows"], job["duplicate_rows"], job["error_rows"]}
}

// refusedFor is the import that is in the way of a file, and how many leads it has left.
func (a *testAPI) refusedFor(rec *httptest.ResponseRecorder) []any {
	a.t.Helper()
	earlier := a.must(http.StatusConflict, rec)["imported_file"].(fields)
	return []any{earlier["import_id"], earlier["leads_left"]}
}

func (a *testAPI) deleteLeadsOf(access string, job fields) {
	a.t.Helper()
	for _, id := range a.leadIDs(access, job["id"].(string)) {
		a.deleteLead(access, id)
	}
}

// holdImports stops every import before it adds a lead, because new leads need their
// source to stay. Previews go on. It has a connection of its own: the pool may only have
// four, and the imports need theirs.
func (a *testAPI) holdImports() (letGo func()) {
	a.t.Helper()
	conn, err := pgx.ConnectConfig(a.t.Context(), a.pool.Config().ConnConfig)
	require.NoError(a.t, err)
	a.t.Cleanup(func() { _ = conn.Close(context.WithoutCancel(a.t.Context())) })
	lock, err := conn.Begin(a.t.Context())
	require.NoError(a.t, err)
	_, err = lock.Exec(a.t.Context(), "SELECT 1 FROM sources FOR UPDATE")
	require.NoError(a.t, err)
	return func() { require.NoError(a.t, lock.Rollback(a.t.Context())) }
}

func (a *testAPI) untilWaiting(requests int) {
	a.t.Helper()
	require.Eventually(a.t, func() bool { return a.count("SELECT count(*) "+lockWaits) == requests }, 20*time.Second, 20*time.Millisecond)
}

// Whatever happens to a lead, it stays one of its import until it is deleted. After that
// the file brings back what it says, not what was changed, and so do the reports.
//
//	WEB-1  5 Jan 10:00  contacted after 60 min, won 9 Jan, 1,500,000
//	WEB-2  6 Jan 10:00  new
//	Citra  7 Jan 10:00  contacted after 30 min
//	Dewi   8 Jan 23:30  contacted after 90 min, lost 10 Jan
func TestPostgresImportAgainAfterItsLeadsWereChanged(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	other, partner := a.newSource(s.access, "Iklan"), a.newPartner(s.access, "Darma")
	file := csvFile{"prospek.csv", "external_id,created_at,contact_name,source,partner,value_idr,contacted_at,won_at,lost_at\n" + strings.Join([]string{
		"WEB-1,2026-01-05 10:00,Agus,Website,Darma,1.500.000,2026-01-05 11:00,2026-01-09 09:00,",
		"WEB-2,2026-01-06 10:00,Bambang,Iklan,,,,,",
		",2026-01-07 10:00,Citra,Website,,,2026-01-07 10:30,,",
		",2026-01-08 23:30,Dewi,Website,Darma,2000000,2026-01-09 01:00,,2026-01-10 08:00",
	}, "\n")}
	// December has the leads that are moved there below.
	const period = "from=2026-01-01&to=2026-01-31&compare=previous"
	inReports := func() (all []fields) {
		for _, path := range []string{
			"overview?", "funnel?", "timeseries?granularity=day&metric=leads&", "timeseries?granularity=week&metric=revenue_idr&",
			"breakdown?by=source&", "breakdown?by=partner&", "response-time?", "heatmap?", "cohorts?cohort=week&",
		} {
			all = append(all, a.must(http.StatusOK, a.get(analyticsPath+path+period, s.access)))
		}
		return all
	}

	first := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	require.Equal(t, []any{4.0, 0.0, 0.0}, countsOf(first))
	stories, before := a.texts(leadStories, "Renovasi Rapi"), inReports()
	// Minutes to contact: 30, 60, 90.
	assert.Equal(t, fields{
		"from": "2026-01-01", "to": "2026-01-31",
		"leads": 4.0, "contacted": 3.0, "qualified": 1.0, "won": 1.0, "lost": 1.0,
		"contacted_rate": 3.0 / 4, "qualified_rate": 1.0 / 4, "win_rate": 1.0 / 4, "closed_win_rate": 1.0 / 2,
		"revenue_idr": 1_500_000.0, "won_without_value": 0.0, "median_seconds_to_contact": 3600.0,
		"won_in_period": fields{"leads": 1.0, "revenue_idr": 1_500_000.0, "without_value": 0.0},
	}, before[0]["current"])

	named := func(name string) string {
		return a.texts("SELECT id::text FROM leads WHERE contact_name = $1", name)[0]
	}
	agus, bambang, citra := named("Agus"), named("Bambang"), named("Citra")
	for _, change := range []struct {
		name string
		make func()
	}{
		{"moved", func() { a.move(s.access, bambang, fields{"stage": "lost", "was_contacted": true}) }},
		{"an imported move undone", func() { a.undo(s.access, agus, lastEvent(a.lead(s.access, agus))) }},
		{"all moves undone", func() { a.undo(s.access, agus, lastEvent(a.lead(s.access, agus))) }},
		{"another time and source", func() {
			a.edit(s.access, agus, fields{"created_at": "2025-12-31T23:59", "source_id": other, "contact_name": "Agus Salim"})
		}},
		{"another partner and value", func() { a.edit(s.access, citra, fields{"partner_id": partner, "value_idr": 7_000_000}) }},
	} {
		change.make()
		for _, path := range []string{importsPath, dryRun} {
			assert.Equal(t, []any{first["id"], 4.0}, a.refusedFor(a.post(path, s.access, file)), change.name)
		}
		assert.Len(t, a.leadIDs(s.access, first["id"].(string)), 4, change.name)
	}
	require.NotEqual(t, before, inReports())

	a.deleteLeadsOf(s.access, first)
	require.Zero(t, a.count("SELECT count(*) FROM leads"))
	assert.Equal(t, 0.0, inReports()[0]["current"].(fields)["leads"])
	assert.Equal(t, []any{4.0, 0.0, 0.0}, countsOf(a.must(http.StatusCreated, a.post(importsPath, s.access, file))))
	assert.Equal(t, stories, a.texts(leadStories, "Renovasi Rapi"))
	assert.Equal(t, before, inReports())
	assert.Zero(t, a.count(driftedLeads))
}

// The page advises to switch phone numbers on and import again. The timezone may be
// corrected in between as well: 10:00 is 03:00 UTC in Jakarta and 01:00 in Jayapura.
func TestPostgresImportAgainWithOtherSettings(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", "created_at,contact_name,contact_phone,source\n2026-01-05 10:00,Agus,0812-3456-7890,Website\n"}
	stored := func() []string {
		return a.texts("SELECT COALESCE(contact_phone, '-') || ' ' || (created_at AT TIME ZONE 'UTC') FROM leads")
	}

	job := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Equal(t, []string{"- 2026-01-05 03:00:00"}, stored())
	a.setOrg(s.access, fields{"store_contact_phones": true, "timezone": "Asia/Jayapura"})
	assert.Equal(t, []any{job["id"], 1.0}, a.refusedFor(a.post(importsPath, s.access, file)), "still the same file")
	a.deleteLeadsOf(s.access, job)
	a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Equal(t, []string{"6281234567890 2026-01-05 01:00:00"}, stored())
}

// While the leads of the file were gone, others with the same external_id came in.
func TestPostgresImportAgainAfterItsIDsWereTaken(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", againHeader + "WEB-1,2026-01-05,Agus,Website,,,\nWEB-2,2026-01-06,Bambang,Website,,,\n"}
	upload := func(want ...any) fields {
		t.Helper()
		assert.Equal(t, want, countsOf(a.must(http.StatusOK, a.post(dryRun, s.access, file))), "preview")
		job := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
		assert.Equal(t, want, countsOf(job))
		return job
	}

	first := upload(2.0, 0.0, 0.0)
	a.deleteLeadsOf(s.access, first)
	one := a.newLead(s.access, source, fields{"external_id": "WEB-1", "contact_name": "Diketik"})
	second := upload(1.0, 1.0, 0.0)
	assert.Equal(t, []any{second["id"], 1.0}, a.refusedFor(a.post(importsPath, s.access, file)), "the typed one does not count")

	a.deleteLeadsOf(s.access, second)
	two := a.newLead(s.access, source, fields{"external_id": "WEB-2", "contact_name": "Diketik juga"})
	third := upload(0.0, 2.0, 0.0)
	fourth := upload(0.0, 2.0, 0.0)
	assert.Equal(t, 2, a.count("SELECT count(*) FROM leads WHERE contact_name LIKE 'Diketik%'"), "they stay as they are")

	a.deleteLead(s.access, one)
	a.deleteLead(s.access, two)
	fifth := upload(2.0, 0.0, 0.0)
	assert.Equal(t, []any{fifth["id"], 2.0}, a.refusedFor(a.post(importsPath, s.access, file)))
	for _, job := range []fields{first, second, third, fourth, fifth} {
		assert.Equal(t, job, a.importReport(s.access, job["id"].(string)), "every report stays as it was")
	}
}

// Two files that share WEB-1 and WEB-2. Only the leads a file added itself keep it out.
func TestPostgresImportAgainWithAnOverlappingFile(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	const shared = againHeader + "WEB-1,2026-01-05,Agus,Website,,,\nWEB-2,2026-01-06,Bambang,Website,,,\n"
	short, long := csvFile{"januari.csv", shared}, csvFile{"januari.csv", shared + "WEB-3,2026-01-07,Citra,Website,,,\n"}
	upload := func(file csvFile, want ...any) fields {
		t.Helper()
		job := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
		assert.Equal(t, want, countsOf(job))
		return job
	}

	shortJob := upload(short, 2.0, 0.0, 0.0)
	longJob := upload(long, 1.0, 2.0, 0.0)
	a.deleteLeadsOf(s.access, shortJob)
	assert.Equal(t, []any{longJob["id"], 1.0}, a.refusedFor(a.post(importsPath, s.access, long)), "Citra is left")

	a.deleteLeadsOf(s.access, longJob)
	longJob = upload(long, 3.0, 0.0, 0.0)
	upload(short, 0.0, 2.0, 0.0)
	a.deleteLeadsOf(s.access, longJob)
	shortJob = upload(short, 2.0, 0.0, 0.0)
	assert.Equal(t, []any{shortJob["id"], 2.0}, a.refusedFor(a.post(importsPath, s.access, short)))
	assert.Equal(t, 2, a.count("SELECT count(*) FROM leads"))
}

func TestPostgresImportAgainAfterTheSourceWasRenamed(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	rename := func(name string) {
		a.must(http.StatusOK, a.do(http.MethodPatch, sourcesPath+"/"+source, fields{"name": name}, withAccess(s.access)))
	}
	file := csvFile{"prospek.csv", againHeader + ",2026-01-05,Agus,Website,,,\n"}

	first := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	rename("Situs")
	assert.Equal(t, []any{first["id"], 1.0}, a.refusedFor(a.post(importsPath, s.access, file)))
	a.deleteLeadsOf(s.access, first)
	preview := a.must(http.StatusOK, a.post(dryRun, s.access, file))
	assert.Equal(t, fields{"names": []any{"Website"}, "total": 1.0}, preview["notices"].(fields)["unknown_sources"])
	assert.Equal(t, []any{0.0, 0.0, 1.0}, countsOf(a.must(http.StatusCreated, a.post(importsPath, s.access, file))))

	rename("WEBSITE")
	last := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Equal(t, []any{1.0, 0.0, 0.0}, countsOf(last))
	assert.Equal(t, []any{last["id"], 1.0}, a.refusedFor(a.post(importsPath, s.access, file)))
	assert.Equal(t, first, a.importReport(s.access, first["id"].(string)))
}

// Three at once, several times over. The rows have no external_id, so every upload that
// got in would add its leads.
func TestPostgresImportAgainManyAtOnce(t *testing.T) {
	t.Parallel()
	const uploads = 3
	a := newTestAPI(t, func(s *testSettings) { s.imports.MaxRunning = uploads })
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", againHeader + ",2026-01-05,Agus,Website,,,\n,2026-01-06,Bambang,Website,,,\n"}

	const rounds = 5
	for round := range rounds {
		letGo := a.holdImports()
		answers := make(chan *httptest.ResponseRecorder, uploads)
		for range uploads {
			go func() { answers <- a.post(importsPath, s.access, file) }()
		}
		a.untilWaiting(uploads)
		letGo()

		var added []fields
		var refused []*httptest.ResponseRecorder
		for range uploads {
			if rec := <-answers; rec.Code == http.StatusCreated {
				added = append(added, a.must(http.StatusCreated, rec))
			} else {
				refused = append(refused, rec)
			}
		}
		require.Len(t, added, 1, "round %d", round)
		for _, rec := range refused {
			assert.Equal(t, []any{added[0]["id"], 2.0}, a.refusedFor(rec), "round %d", round)
		}
		require.Equal(t, 2, a.count("SELECT count(*) FROM leads"), "round %d", round)
		a.deleteLeadsOf(s.access, added[0])
	}
	assert.Equal(t, rounds, a.count("SELECT count(DISTINCT file_hash) FROM import_jobs"))
}

// The one that was faster does not get through, so the one behind it does.
func TestPostgresImportAgainBehindOneThatFails(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", againHeader + ",2026-01-05,Agus,Website,,,\n"}
	old := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	a.deleteLeadsOf(s.access, old)

	letGo := a.holdImports()
	send := func() chan *httptest.ResponseRecorder {
		answer := make(chan *httptest.ResponseRecorder, 1)
		go func() { answer <- a.post(importsPath, s.access, file) }()
		return answer
	}
	first := send()
	a.untilWaiting(1)
	second := send()
	a.untilWaiting(2)
	require.Equal(t, 1, a.count("SELECT count(pg_cancel_backend(pid)) "+lockWaits+" AND query LIKE '%INSERT INTO leads%'"))
	assert.Equal(t, http.StatusInternalServerError, (<-first).Code)
	a.untilWaiting(1)
	letGo()

	job := a.must(http.StatusCreated, <-second)
	assert.Equal(t, []any{job["id"], 1.0}, a.refusedFor(a.post(importsPath, s.access, file)))
	assert.Equal(t, 1, a.count("SELECT count(*) FROM leads"))
	assert.Equal(t, 2, a.count("SELECT count(*) FROM import_jobs"))
}

// A preview neither waits for an import of the same file nor sees anything of it before
// it is done.
func TestPostgresPreviewWhileTheFileIsImported(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", againHeader + "WEB-1,2026-01-05,Agus,Website,,,\n,2026-01-06,Bambang,Website,,,\n"}

	for _, round := range []string{"new", "again"} {
		letGo := a.holdImports()
		running := make(chan *httptest.ResponseRecorder, 1)
		go func() { running <- a.post(importsPath, s.access, file) }()
		a.untilWaiting(1)
		assert.Equal(t, []any{2.0, 0.0, 0.0}, countsOf(a.must(http.StatusOK, a.post(dryRun, s.access, file))), round)
		letGo()
		job := a.must(http.StatusCreated, <-running)
		assert.Equal(t, []any{2.0, 0.0, 0.0}, countsOf(job), round)
		assert.Equal(t, []any{job["id"], 2.0}, a.refusedFor(a.post(dryRun, s.access, file)), round)
		a.deleteLeadsOf(s.access, job)
	}
}

// The last lead is deleted at the moment the file comes in. Whoever is first, the leads
// are never there twice, and a refusal never says that none are left.
func TestPostgresImportAgainWhileTheLastLeadIsDeleted(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", againHeader + "WEB-1,2026-01-05,Agus,Website,,,\n"}
	job := a.must(http.StatusCreated, a.post(importsPath, s.access, file))

	// Not committed yet, so for everyone else the lead is still there.
	deletion, err := a.pool.Begin(t.Context())
	require.NoError(t, err)
	t.Cleanup(func() { _ = deletion.Rollback(context.WithoutCancel(t.Context())) })
	_, err = deletion.Exec(t.Context(), "DELETE FROM leads")
	require.NoError(t, err)
	assert.Equal(t, []any{job["id"], 1.0}, a.refusedFor(a.post(importsPath, s.access, file)))
	require.NoError(t, deletion.Commit(t.Context()))
	job = a.must(http.StatusCreated, a.post(importsPath, s.access, file))

	for round := range 15 {
		last := a.leadIDs(s.access, job["id"].(string))
		require.Len(t, last, 1)
		deleted := make(chan int, 1)
		go func() {
			deleted <- a.do(http.MethodDelete, leadsPath+"/"+last[0], nil, withAccess(s.access)).Code
		}()
		rec := a.post(importsPath, s.access, file)
		require.Equal(t, http.StatusNoContent, <-deleted)
		if rec.Code == http.StatusConflict {
			assert.Equal(t, []any{job["id"], 1.0}, a.refusedFor(rec), "round %d", round)
			require.Zero(t, a.count("SELECT count(*) FROM leads"))
			rec = a.post(importsPath, s.access, file)
		}
		job = a.must(http.StatusCreated, rec)
		assert.Equal(t, 1.0, job["ok_rows"], "round %d", round)
		require.Equal(t, 1, a.count("SELECT count(*) FROM leads"))
	}
}

// Which names count as the same, and from which rows they are taken.
func TestPostgresImportMissingNamesAreTheSameNames(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "KAFÉ Élan")
	a.newSource(s.access, "Website")
	resting := a.newPartner(s.access, "Darma")
	a.must(http.StatusOK, a.do(http.MethodPatch, partnersPath+"/"+resting, fields{"active": false}, withAccess(s.access)))
	const header = "external_id,created_at,contact_name,contact_phone,source,partner\n"
	missing := func(rows ...string) (preview fields, sources, partners any) {
		t.Helper()
		preview = a.must(http.StatusOK, a.post(dryRun, s.access, csvFile{"prospek.csv", header + strings.Join(rows, "\n")}))
		notices := preview["notices"].(fields)
		return preview, notices["unknown_sources"], notices["unknown_partners"]
	}
	names := func(names ...any) fields {
		return fields{"names": append([]any{}, names...), "total": float64(len(names))}
	}

	preview, sources, partners := missing(
		"A-1,2026-01-05,Agus,,kafé élan,darma",
		"A-1,2026-01-05,Dua kali,,\"\u00a0Kafé ÉLAN \t\",\" DARMA \"",
		// Everything else in these is wrong too.
		"A-2,kemarin,,12,Toko ÇELİK,Ibu Ñusa",
		"A-3,2030-01-01,Di masa depan,,toko çelİk,ibu ñUSA",
		"A-4,,Tanpa tanggal,,\"Pameran, Mei\",",
		"A-5,2026-01-05,Bambang,,Website,\"Pak \"\"Jo\"\"\"",
	)
	assert.Equal(t, []any{1.0, 1.0, 4.0}, countsOf(preview))
	assert.Equal(t, names("Toko ÇELİK", "Pameran, Mei"), sources)
	assert.Equal(t, names("Ibu Ñusa", `Pak "Jo"`), partners, "one who takes no more leads is not missing")

	// The list of errors ends after 1,000 rows, the names do not.
	rows := make([]string, 1_100)
	for i := range rows {
		rows[i] = ",kemarin,Agus,,Website,"
	}
	rows[1_050] = ",kemarin,Agus,,Jauh di Bawah,"
	preview, sources, _ = missing(rows...)
	assert.Equal(t, true, preview["errors_truncated"])
	assert.Equal(t, names("Jauh di Bawah"), sources)

	// A source can have 80 characters, whatever they take in bytes.
	longest := strings.Repeat("é", 80)
	_, sources, _ = missing(",2026-01-05,Agus,,"+longest+",", ",2026-01-05,Agus,,"+longest+"é,")
	assert.Equal(t, names(longest, longest+"…"), sources)
	a.newSource(s.access, longest)
	preview, sources, _ = missing(",2026-01-05,Agus,," + strings.ToUpper(longest) + ",")
	assert.Equal(t, names(), sources)
	assert.Equal(t, 1.0, preview["ok_rows"])
	many := make([]string, 0, 22)
	for i := range 21 {
		many = append(many, fmt.Sprintf(",2026-01-05,Agus,,Sumber %d,", i))
	}
	_, sources, _ = missing(append(many, ",2026-01-05,Agus,,SUMBER 20,")...)
	assert.Len(t, sources.(fields)["names"], 20)
	assert.Equal(t, 21.0, sources.(fields)["total"])
}

// These names have a character that does not show: copied from a chat, or a line break
// in the cell. A name that is there must not be listed as one that has to be added,
// because adding it is refused and nothing says what is wrong.
func TestPostgresImportMissingNamesWithInvisibleCharacters(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Iklan Instagram")
	for name, cell := range map[string]string{
		"no-break space": "Iklan\u00a0Instagram", "two spaces": "iklan  instagram",
		"left-to-right mark": "\u200eIklan Instagram", "zero width space": "Iklan\u200b Instagram", "line break": "\"Iklan\nInstagram\"",
	} {
		preview := a.must(http.StatusOK, a.post(dryRun, s.access, csvFile{"prospek.csv", againHeader + ",2026-01-05,Agus," + cell + ",,,\n"}))
		assert.Empty(t, preview["notices"].(fields)["unknown_sources"].(fields)["names"], name)
		assert.Equal(t, 1.0, preview["ok_rows"], name)
	}
	preview := a.must(http.StatusOK, a.post(dryRun, s.access, csvFile{"prospek.csv", againHeader + ",2026-01-05,Agus,\u200b,,,\n"}))
	assert.Equal(t, 0.0, preview["notices"].(fields)["unknown_sources"].(fields)["total"], "there is no name to show")
	assert.Equal(t, 1.0, preview["error_rows"])
}
