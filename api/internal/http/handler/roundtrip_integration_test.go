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
)

// leadStories has a line for each lead of an organization with all it has and every
// event, to the second.
const leadStories = `
	SELECT concat_ws(' | ', l.contact_name, COALESCE(l.external_id, '-'), s.name, COALESCE(p.name::text, '-'),
		COALESCE(l.contact_phone, '-'), COALESCE(l.value_idr::text, '-'), l.current_stage,
		(SELECT string_agg(COALESCE(e.stage_from, '') || '>' || e.stage_to || ' ' || date_trunc('second', e.occurred_at AT TIME ZONE 'UTC')
				|| COALESCE(' ' || e.lost_reason, '') || COALESCE(' ' || e.lost_reason_text, ''),
			', ' ORDER BY e.occurred_at, e.id) FROM lead_events e WHERE e.org_id = l.org_id AND e.lead_id = l.id))
	FROM leads l
	JOIN organizations o ON o.id = l.org_id
	JOIN sources s ON s.org_id = l.org_id AND s.id = l.source_id
	LEFT JOIN partners p ON p.org_id = l.org_id AND p.id = l.partner_id
	WHERE o.name = $1 ORDER BY 1`

// everyPath is a file with a lead for every set of stages on the way, each of them
// still open, won and lost: 8 x 3 leads. No two came in at the same second.
func everyPath() string {
	var file strings.Builder
	file.WriteString("external_id,created_at,contact_name,contact_phone,source,partner,value_idr,contacted_at,qualified_at,proposal_at,won_at,lost_at,lost_reason\n")
	for n := range 24 {
		at := time.Date(2026, 1, 5, 1, 0, 0, 0, time.UTC).Add(time.Duration(n) * (25*time.Hour + 7*time.Second))
		cells := []string{
			"", at.Format(time.RFC3339), fmt.Sprintf("Prospek %02d", n), fmt.Sprintf("0812-3456-%04d", n),
			[]string{"Website", "Iklan"}[n%2], []string{"", "Darma", "Dago"}[n%3], fmt.Sprint(n * 1_275_000), "", "", "", "", "", "",
		}
		if n%4 == 0 {
			cells[0], cells[3], cells[6] = fmt.Sprintf("WEB-%d", n), "", ""
		}
		reached := func(column int) {
			at = at.Add(time.Hour + time.Minute + time.Second)
			cells[column] = at.Format(time.RFC3339)
		}
		for stage := range 3 {
			if n/3>>stage&1 == 1 {
				reached(7 + stage)
			}
		}
		if end := n % 3; end > 0 {
			reached(10 + end - 1)
			if end == 2 {
				cells[12] = []string{"", "Harga", "di luar  layanan atau area", "Lainnya: pindah; ke Bandung", "Lainnya"}[n/3%5]
			}
		}
		file.WriteString(strings.Join(cells, ",") + "\n")
	}
	return file.String()
}

func TestPostgresExportComesBackTheSame(t *testing.T) {
	t.Parallel()
	for _, timezone := range []string{"Asia/Jakarta", "Asia/Jayapura", "America/New_York"} {
		t.Run(timezone, func(t *testing.T) {
			a := newTestAPI(t)
			// Exports have no fractions of a second, so there have to be some.
			a.now = a.now.Add(123_456 * time.Microsecond)
			setUp := func(email, organization string) (s signIn, website, partner string) {
				s = a.register(email, organization)
				a.setOrg(s.access, fields{"timezone": timezone, "store_contact_phones": true})
				website, partner = a.newSource(s.access, "Website"), a.newPartner(s.access, "Darma")
				a.newSource(s.access, "Iklan")
				a.newPartner(s.access, "Dago")
				return s, website, partner
			}
			from, website, partner := setUp(ownerEmail, "Renovasi Rapi")

			a.must(http.StatusCreated, a.post(importsPath, from.access, csvFile{"semua.csv", everyPath()}))
			assert.Equal(t, []string{"contacted 1", "lost 8", "new 1", "proposal 4", "qualified 2", "won 8"},
				a.texts("SELECT current_stage || ' ' || count(*) FROM leads GROUP BY current_stage ORDER BY 1"))
			imported := a.texts("SELECT id::text FROM leads WHERE contact_name = 'Prospek 04'")[0]
			a.undo(from.access, imported, lastEvent(a.lead(from.access, imported)))
			a.move(from.access, imported, fields{"stage": "lost"})

			// By hand, with three events in one second.
			quick := a.newLead(from.access, website, fields{"contact_name": "Cepat", "contact_phone": "+81 3 1234 5678"})
			for _, stage := range []string{"contacted", "won"} {
				a.now = a.now.Add(300 * time.Millisecond)
				a.move(from.access, quick, fields{"stage": stage})
			}
			for _, contacted := range []bool{true, false} {
				lead := a.newLead(from.access, website, fields{"contact_name": fmt.Sprint("Batal ", contacted), "created_at": "2026-02-20T09:00"})
				a.move(from.access, lead, fields{"stage": "lost", "was_contacted": contacted, "occurred_at": "2026-02-20T09:30"})
			}
			corrected := a.newLead(from.access, website, fields{
				"contact_name": "Salah", "created_at": "2026-02-21T09:00", "partner_id": partner, "external_id": "WEB-99",
			})
			a.move(from.access, corrected, fields{"stage": "qualified", "occurred_at": "2026-02-21T10:00"})
			detail := a.move(from.access, corrected, fields{"stage": "won", "occurred_at": "2026-02-21T11:00", "value_idr": 5_000_000})
			a.undo(from.access, corrected, lastEvent(detail))
			a.move(from.access, corrected, fields{"stage": "proposal", "occurred_at": "2026-02-21T12:00", "value_idr": 0})
			a.edit(from.access, corrected, fields{
				"contact_name": "Dewi \"Ibu\"; Toko, Bandung", "created_at": "2026-02-19T23:59", "partner_id": nil, "contact_phone": "0812 3456 7890",
			})
			const leads = 24 + 4
			stories := a.texts(leadStories, "Renovasi Rapi")
			require.Len(t, stories, leads)

			// Oldest first. The other way round, leads of one second change places.
			export := func(s signIn, query string) *httptest.ResponseRecorder { return a.get(exportPath+query, s.access) }
			const oldest = "?sort=created_at"
			file := csvFile{"prospek.csv", export(from, oldest).Body.String()}
			require.Len(t, csvRows(t, export(from, oldest)), 1+leads)

			to, _, _ := setUp("budi@biliar88.id", "Biliar 88")
			preview := a.must(http.StatusOK, a.post(importsPath+"?dry_run=true", to.access, file))
			assert.Equal(t, []any{float64(leads), []any{}}, []any{preview["ok_rows"], preview["errors"]})
			notices := preview["notices"].(fields)
			assert.Equal(t, []any{[]any{}, 0.0}, []any{notices["ignored_columns"], notices["rows_without_clock_time"]})
			a.must(http.StatusCreated, a.post(importsPath, to.access, file))
			assert.Equal(t, stories, a.texts(leadStories, "Biliar 88"))
			assert.Equal(t, file.content, export(to, oldest).Body.String())
			assert.Zero(t, a.count(driftedLeads))

			// The usual order is newest first.
			third, _, _ := setUp("dewi@kliniksehat.id", "Klinik Sehat")
			a.must(http.StatusCreated, a.post(importsPath, third.access, csvFile{"prospek.csv", export(from, "").Body.String()}))
			assert.Equal(t, stories, a.texts(leadStories, "Klinik Sehat"))
			assert.ElementsMatch(t, csvRows(t, export(from, "")), csvRows(t, export(third, "")))
		})
	}
}

// On 2 November 2025 New York has the hour from 01:00 to 02:00 twice, first with
// UTC-4 and then with UTC-5.
func TestPostgresExportOfTheHourThatComesTwice(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	from, to := a.register(ownerEmail, "Renovasi Rapi"), a.register("budi@biliar88.id", "Biliar 88")
	for _, s := range []signIn{from, to} {
		a.setOrg(s.access, fields{"timezone": "America/New_York"})
		a.newSource(s.access, "Website")
	}
	a.must(http.StatusCreated, a.post(importsPath, from.access, csvFile{"prospek.csv", "created_at,contact_name,source,contacted_at\n" +
		"2025-11-02T06:30:00Z,Kedua kali 01.30,Website,\n" +
		// 20 minutes later, but the clock shows 40 minutes less.
		"2025-11-02T05:50:00Z,01.50 lalu 01.10,Website,2025-11-02T06:10:00Z\n"}))

	job := a.must(http.StatusCreated, a.post(importsPath, to.access, csvFile{"prospek.csv", a.get(exportPath, from.access).Body.String()}))
	assert.Empty(t, job["errors"])
	assert.Equal(t, 2.0, job["ok_rows"])
	// Without a single lead there is nothing to list.
	if job["ok_rows"] != 0.0 {
		assert.Equal(t, a.texts(leadStories, "Renovasi Rapi"), a.texts(leadStories, "Biliar 88"))
	}
}

// The export reads the leads first and their events after that. In between, someone
// else undoes a move.
func TestPostgresExportIsOfOneMoment(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	lead := a.newLead(s.access, a.newSource(s.access, "Website"), fields{"created_at": "2026-03-02T09:00"})
	event := lastEvent(a.move(s.access, lead, fields{"stage": "won", "occurred_at": "2026-03-02T10:00"}))

	// The first thing an export wants from this table is the times of the stages.
	other, err := a.pool.Begin(t.Context())
	require.NoError(t, err)
	// Closing the pool waits for this connection, also when the test fails.
	t.Cleanup(func() { _ = other.Rollback(context.WithoutCancel(t.Context())) })
	_, err = other.Exec(t.Context(), "LOCK TABLE lead_events")
	require.NoError(t, err)
	answer := make(chan *httptest.ResponseRecorder, 1)
	go func() { answer <- a.get(exportPath, s.access) }()
	require.Eventually(t, func() bool {
		return a.count("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'") == 1
	}, 20*time.Second, 20*time.Millisecond)

	_, err = other.Exec(t.Context(), "DELETE FROM lead_events WHERE lead_id = $1 AND id = $2::text::bigint", lead, event)
	require.NoError(t, err)
	_, err = other.Exec(t.Context(), "UPDATE leads SET current_stage = 'new', first_contacted_at = NULL, closed_at = NULL WHERE id = $1", lead)
	require.NoError(t, err)
	require.NoError(t, other.Commit(t.Context()))

	row := csvRows(t, <-answer)[1]
	assert.Equal(t, []string{"2026-03-02 10:00:00", "won"}, []string{row[10], row[14]}, "as it was before")
	row = csvRows(t, a.get(exportPath, s.access))[1]
	assert.Equal(t, []string{"", "new"}, []string{row[10], row[14]})
}
