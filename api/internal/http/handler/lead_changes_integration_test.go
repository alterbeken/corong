//go:build integration

package handler

import (
	"context"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (a *testAPI) move(access, lead string, body fields) fields {
	a.t.Helper()
	if _, named := body["value_idr"]; body["stage"] == "won" && !named {
		body = maps.Clone(body)
		body["value_idr"] = nil
	}
	return a.must(http.StatusCreated, a.post(leadsPath+"/"+lead+"/events", access, body))
}

func (a *testAPI) undo(access, lead, event string) fields {
	a.t.Helper()
	return a.must(http.StatusOK, a.do(http.MethodDelete, leadsPath+"/"+lead+"/events/"+event, nil, withAccess(access)))
}

func (a *testAPI) edit(access, lead string, body fields) fields {
	a.t.Helper()
	return a.must(http.StatusOK, a.do(http.MethodPatch, leadsPath+"/"+lead, body, withAccess(access)))
}

func (a *testAPI) lead(access, lead string) fields {
	a.t.Helper()
	return a.must(http.StatusOK, a.get(leadsPath+"/"+lead, access))
}

func (a *testAPI) setOrg(access string, body fields) {
	a.t.Helper()
	a.must(http.StatusOK, a.do(http.MethodPatch, orgPath, body, withAccess(access)))
}

// eventIDs lists the events of a lead, oldest first.
func eventIDs(detail fields) (ids []string) {
	for _, id := range column(detail["events"], "id") {
		ids = append(ids, fmt.Sprintf("%.0f", id))
	}
	return ids
}

func lastEvent(detail fields) string {
	ids := eventIDs(detail)
	return ids[len(ids)-1]
}

// columnsOf is what the events and the value say about a lead: stage, first
// contact, end and value.
func columnsOf(detail fields) []any {
	l := detail["lead"].(fields)
	return []any{l["stage"], l["first_contacted_at"], l["closed_at"], l["value_idr"]}
}

// The clock is at 09:00 UTC, which is 18:00 in Jayapura.
func TestPostgresTimesOfLeads(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	a.setOrg(s.access, fields{"timezone": "Asia/Jayapura"})
	create := func(at string) fields {
		return fields{"contact_name": "Wahyu", "source_id": source, "created_at": at}
	}

	for typed, want := range map[string]string{
		"2026-03-02T09:00":          "2026-03-02T00:00:00Z",
		"2026-03-02T09:00:42":       "2026-03-02T00:00:42Z",
		"2026-03-02T09:00:00+07:00": "2026-03-02T02:00:00Z",
		"":                          "2026-03-02T09:00:00Z",
		// Four minutes ahead is a clock that runs fast.
		"2026-03-02T18:04": "2026-03-02T09:00:00Z",
	} {
		detail := a.must(http.StatusCreated, a.post(leadsPath, s.access, create(typed)))
		assert.Equal(t, want, detail["lead"].(fields)["created_at"], typed)
		assert.Equal(t, []any{want}, column(detail["events"], "occurred_at"), typed)
	}
	untimed := a.lead(s.access, a.newLead(s.access, source, nil))
	assert.Equal(t, "2026-03-02T09:00:00Z", untimed["lead"].(fields)["created_at"], "left out")

	before := a.count("SELECT count(*) FROM leads")
	for typed, want := range map[string]string{
		"2026-03-02T18:06":      "created_at in_future",
		"1999-12-31T23:59":      "created_at too_old",
		"kemarin":               "created_at invalid_time",
		"2026-02-30T09:00":      "created_at invalid_time",
		strings.Repeat("2", 41): "created_at too_long",
	} {
		assert.Equal(t, []string{want}, a.fieldCodes(a.post(leadsPath, s.access, create(typed))), typed)
	}
	assert.Equal(t, before, a.count("SELECT count(*) FROM leads"))

	lead := a.newLead(s.access, source, fields{"created_at": "2026-03-02T09:00:42"})
	for typed, want := range map[string]string{
		"2026-03-02T08:59":      "occurred_at out_of_order",
		"2026-03-02T09:00:41":   "occurred_at out_of_order",
		"1999-12-31T23:59":      "occurred_at out_of_order",
		"2026-03-02T18:06":      "occurred_at in_future",
		"kemarin":               "occurred_at invalid_time",
		strings.Repeat("2", 41): "occurred_at too_long",
	} {
		rec := a.post(leadsPath+"/"+lead+"/events", s.access, fields{"stage": "contacted", "occurred_at": typed})
		assert.Equal(t, []string{want}, a.fieldCodes(rec), typed)
	}
	assert.Equal(t, []any{"new", nil, nil, nil}, columnsOf(a.lead(s.access, lead)))

	a.move(s.access, lead, fields{"stage": "contacted", "occurred_at": "2026-03-02T09:00"})
	a.move(s.access, lead, fields{"stage": "qualified", "occurred_at": "2026-03-02T09:30:00+07:00"})
	a.move(s.access, lead, fields{"stage": "proposal", "occurred_at": "2026-03-02T11:30"})
	detail := a.move(s.access, lead, fields{"stage": "won", "occurred_at": ""})
	assert.Equal(t, []any{
		"2026-03-02T00:00:42Z", "2026-03-02T00:00:42Z", "2026-03-02T02:30:00Z", "2026-03-02T02:30:00Z", "2026-03-02T09:00:00Z",
	}, column(detail["events"], "occurred_at"), "the minute of the last event is that same moment")
	assert.Equal(t, []any{"new", "contacted", "qualified", "proposal", "won"}, column(detail["events"], "stage_to"))
	assert.Equal(t, []any{"won", "2026-03-02T00:00:42Z", "2026-03-02T09:00:00Z", nil}, columnsOf(detail))
	late := a.post(leadsPath+"/"+lead+"/events", s.access, fields{"stage": "lost", "occurred_at": "2026-03-02T08:59"})
	assert.Equal(t, http.StatusConflict, late.Code, "the stage is the real problem")
	assert.Zero(t, a.count(driftedLeads))
}

// Five leads that came in at 09:00 in Jakarta:
//
//	N1  lost at 10:00, contacted            60 min
//	N2  lost at 11:00, not contacted
//	N3  contacted at 09:10, lost at 12:00   10 min
//	N4  still new
//	N5  lost at 09:00, contacted            0 min
func TestPostgresLostStraightFromNew(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	lead := func() string { return a.newLead(s.access, source, fields{"created_at": "2026-03-02T09:00"}) }
	steps := func(detail fields) (list []string) {
		for _, e := range detail["events"].([]any)[1:] {
			event := e.(fields)
			list = append(list, fmt.Sprint(event["stage_from"], " ", event["stage_to"], " ", event["occurred_at"]))
		}
		return list
	}

	n1 := lead()
	for _, body := range []fields{{"stage": "lost"}, {"stage": "lost", "was_contacted": nil}} {
		assert.Equal(t, []string{"was_contacted required"}, a.fieldCodes(a.post(leadsPath+"/"+n1+"/events", s.access, body)))
	}
	assert.Equal(t, []any{"new", nil, nil, nil}, columnsOf(a.lead(s.access, n1)))

	detail := a.move(s.access, n1, fields{"stage": "lost", "was_contacted": true, "occurred_at": "2026-03-02T10:00"})
	assert.Equal(t, []string{"new contacted 2026-03-02T03:00:00Z", "contacted lost 2026-03-02T03:00:00Z"}, steps(detail))
	assert.Equal(t, []any{"lost", "2026-03-02T03:00:00Z", "2026-03-02T03:00:00Z", nil}, columnsOf(detail))

	detail = a.move(s.access, lead(), fields{"stage": "lost", "was_contacted": false, "occurred_at": "2026-03-02T11:00"})
	assert.Equal(t, []string{"new lost 2026-03-02T04:00:00Z"}, steps(detail))
	assert.Equal(t, []any{"lost", nil, "2026-03-02T04:00:00Z", nil}, columnsOf(detail))

	n3 := lead()
	a.move(s.access, n3, fields{"stage": "contacted", "occurred_at": "2026-03-02T09:10"})
	detail = a.move(s.access, n3, fields{"stage": "lost", "was_contacted": false, "occurred_at": "2026-03-02T12:00"})
	assert.Equal(t, []string{"new contacted 2026-03-02T02:10:00Z", "contacted lost 2026-03-02T05:00:00Z"}, steps(detail), "not used for other moves")
	lead()
	a.move(s.access, lead(), fields{"stage": "lost", "was_contacted": true, "occurred_at": "2026-03-02T09:00"})
	assert.Zero(t, a.count(driftedLeads))

	report := func(path string) fields {
		return a.must(http.StatusOK, a.get(analyticsPath+path+"from=2026-03-02&to=2026-03-02", s.access))["current"].(fields)
	}
	overview := report("overview?")
	assert.Equal(t, []any{5.0, 3.0, 0.0, 4.0, 3.0 / 5}, []any{
		overview["leads"], overview["contacted"], overview["qualified"], overview["lost"], overview["contacted_rate"],
	})
	assert.Equal(t, 600.0, overview["median_seconds_to_contact"], "0, 10 and 60 minutes")
	stages := report("funnel?")["stages"]
	assert.Equal(t, []any{5.0, 3.0, 0.0, 0.0, 0.0}, column(stages, "reached"))
	assert.Equal(t, []any{1.0, 3.0, 0.0, 0.0, 0.0}, column(stages, "lost_here"), "N2, then N1 N3 N5")
	assert.Equal(t, []any{1.0, 0.0, 0.0, 0.0, 0.0}, column(stages, "open_here"), "N4")
	waits := report("response-time?")
	assert.Equal(t, []any{5.0, 2.0, 600.0}, []any{waits["leads"], waits["not_contacted"], waits["median_seconds"]})
	// Exactly an hour starts the group of one to four hours.
	assert.Equal(t, []any{1.0, 1.0, 0.0, 1.0, 0.0, 0.0}, column(waits["buckets"], "leads"), "N5, N3, N1")
}

func TestPostgresValueOfWonLeads(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	value := func(lead fields, moves ...fields) any {
		id := a.newLead(s.access, source, lead)
		for _, move := range moves {
			a.move(s.access, id, move)
		}
		return a.lead(s.access, id)["lead"].(fields)["value_idr"]
	}
	estimate := fields{"value_idr": 5_000_000}

	assert.Nil(t, value(estimate, fields{"stage": "won", "value_idr": nil}), "the estimate is no revenue")
	assert.Nil(t, value(nil, fields{"stage": "won", "value_idr": nil}))
	assert.Equal(t, 4_000_000.0, value(estimate, fields{"stage": "won", "value_idr": 4_000_000}))
	assert.Equal(t, 0.0, value(estimate, fields{"stage": "won", "value_idr": 0}), "zero is a known value")
	assert.Equal(t, 5_000_000.0, value(estimate, fields{"stage": "contacted"}, fields{"stage": "qualified"}, fields{"stage": "proposal"}))
	assert.Equal(t, 6_000_000.0, value(estimate, fields{"stage": "proposal", "value_idr": 6_000_000}, fields{"stage": "lost"}))

	assert.Nil(t, value(estimate, fields{"stage": "contacted", "value_idr": nil}))

	silent := a.newLead(s.access, source, estimate)
	won := func(body fields) []string {
		body["stage"] = "won"
		return a.fieldCodes(a.post(leadsPath+"/"+silent+"/events", s.access, body))
	}
	assert.Equal(t, []string{"value_idr required"}, won(fields{}), "neither the estimate nor nothing without a word")
	assert.Equal(t, []string{"value_idr out_of_range"}, won(fields{"value_idr": -1}))
	assert.Equal(t, []string{"value_idr out_of_range"}, won(fields{"value_idr": 1_000_000_000_001}))
	assert.Equal(t, 1, a.count("SELECT count(*) FROM lead_events WHERE lead_id = $1", silent))

	overview := a.must(http.StatusOK, a.get(analyticsPath+"overview?from=2026-03-02&to=2026-03-02", s.access))["current"].(fields)
	assert.Equal(t, []any{8.0, 4.0, 2.0, 4_000_000.0},
		[]any{overview["leads"], overview["won"], overview["won_without_value"], overview["revenue_idr"]})
}

// Every lead typed in here came in at 09:00 in Jakarta, with an estimate of
// 1,000,000.
func TestPostgresUndoMove(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	newLead := func() string {
		return a.newLead(s.access, source, fields{"created_at": "2026-03-02T09:00", "value_idr": 1_000_000})
	}
	untouched := []any{"new", nil, nil, 1_000_000.0}
	const ten, eleven = "2026-03-02T03:00:00Z", "2026-03-02T04:00:00Z"
	at := func(clock, stage string, value any) fields {
		body := fields{"stage": stage, "occurred_at": "2026-03-02T" + clock}
		if value != nil {
			body["value_idr"] = value
		}
		return body
	}
	lost := func(contacted bool, value any) fields {
		body := at("10:00", "lost", value)
		body["was_contacted"] = contacted
		return body
	}

	for _, tt := range []struct {
		name  string
		moves []fields
		after []any
		// What each undo leaves, down to the lead as it came in.
		undone [][]any
	}{
		{"contacted", []fields{at("10:00", "contacted", 2_000_000)}, []any{"contacted", ten, nil, 2_000_000.0}, [][]any{untouched}},
		{"won without a value", []fields{at("10:00", "won", nil)}, []any{"won", ten, ten, nil}, [][]any{untouched}},
		{
			"won after a proposal", []fields{at("10:00", "proposal", 2_000_000), at("11:00", "won", 3_000_000)},
			[]any{"won", ten, eleven, 3_000_000.0}, [][]any{{"proposal", ten, nil, 2_000_000.0}, untouched},
		},
		{
			"lost after contact", []fields{lost(true, 2_000_000)},
			[]any{"lost", ten, ten, 2_000_000.0}, [][]any{{"contacted", ten, nil, 1_000_000.0}, untouched},
		},
		{"lost without contact", []fields{lost(false, nil)}, []any{"lost", nil, ten, 1_000_000.0}, [][]any{untouched}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			lead := newLead()
			for _, move := range tt.moves {
				a.move(s.access, lead, move)
			}
			detail := a.lead(s.access, lead)
			assert.Equal(t, tt.after, columnsOf(detail))
			for _, want := range tt.undone {
				detail = a.undo(s.access, lead, lastEvent(detail))
				assert.Equal(t, want, columnsOf(detail))
				assert.Equal(t, detail, a.lead(s.access, lead), "the answer is what is stored")
				assert.Zero(t, a.count(driftedLeads))
			}
			assert.Len(t, detail["events"], 1)

			detail = a.move(s.access, lead, at("11:00", "won", 5_000_000))
			assert.Equal(t, []any{"won", eleven, eleven, 5_000_000.0}, columnsOf(detail), "it can move again")
			assert.Zero(t, a.count(driftedLeads))
		})
	}

	t.Run("imported", func(t *testing.T) {
		job := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", "" +
			"external_id,created_at,contact_name,source,value_idr,contacted_at,won_at\n" +
			"WEB-1,2026-01-05 10:00,Rizal,Website,1275000,2026-01-06 10:00,2026-01-08 10:00\n"}))
		lead := a.texts("SELECT id::text FROM leads WHERE external_id = 'WEB-1'")[0]
		detail := a.undo(s.access, lead, lastEvent(a.lead(s.access, lead)))
		assert.Equal(t, []any{"contacted", "2026-01-06T03:00:00Z", nil, 1_275_000.0}, columnsOf(detail))
		assert.Equal(t, []string{"import " + job["id"].(string)}, a.texts(`SELECT concat_ws(' ', meta->'moved_by'->>'kind', meta->'moved_by'->>'id')
			FROM audit_log WHERE action = 'lead.move_undone' AND entity_id = $1`, lead))
		detail = a.undo(s.access, lead, lastEvent(detail))
		assert.Equal(t, []any{"new", nil, nil, 1_275_000.0}, columnsOf(detail))
		rec := a.do(http.MethodDelete, leadsPath+"/"+lead+"/events/"+lastEvent(detail), nil, withAccess(s.access))
		assert.Equal(t, http.StatusConflict, rec.Code, "its arrival")
		assert.Zero(t, a.count(driftedLeads))
	})

	t.Run("a value corrected since stays", func(t *testing.T) {
		for _, tt := range []struct{ won, corrected any }{{3_000_000, 4_000_000.0}, {nil, 4_000_000.0}, {3_000_000, nil}} {
			lead := newLead()
			a.move(s.access, lead, at("10:00", "won", tt.won))
			detail := a.undo(s.access, lead, lastEvent(a.edit(s.access, lead, fields{"value_idr": tt.corrected})))
			assert.Equal(t, []any{"new", nil, nil, tt.corrected}, columnsOf(detail))
			assert.Zero(t, a.count("SELECT count(*) FROM audit_log WHERE action = 'lead.move_undone' AND entity_id = $1 AND meta ? 'value_idr'", lead),
				"the undo did not change it")
		}
	})

	t.Run("a move of the version before this one", func(t *testing.T) {
		lead := newLead()
		detail := a.move(s.access, lead, at("10:00", "won", 3_000_000))
		_, err := a.pool.Exec(t.Context(), "UPDATE lead_events SET meta = meta - 'value' WHERE lead_id = $1", lead)
		require.NoError(t, err)
		detail = a.undo(s.access, lead, lastEvent(detail))
		assert.Equal(t, []any{"new", nil, nil, 3_000_000.0}, columnsOf(detail), "nobody knows what it was before")
	})

	t.Run("refusals", func(t *testing.T) {
		lead, other := newLead(), newLead()
		a.move(s.access, lead, at("10:00", "contacted", nil))
		before := a.move(s.access, lead, at("11:00", "qualified", nil))
		foreign := lastEvent(a.move(s.access, other, at("10:00", "contacted", nil)))
		entries, ids := a.count("SELECT count(*) FROM audit_log"), eventIDs(before)
		remove := func(lead, event string) int {
			return a.do(http.MethodDelete, leadsPath+"/"+lead+"/events/"+event, nil, withAccess(s.access)).Code
		}
		assert.Equal(t, http.StatusConflict, remove(lead, ids[0]), "the arrival")
		assert.Equal(t, http.StatusConflict, remove(lead, ids[1]), "not the last")
		assert.Equal(t, http.StatusNotFound, remove(lead, "999999999"), "no such event")
		assert.Equal(t, http.StatusNotFound, remove(lead, foreign), "one of another lead")
		assert.Equal(t, http.StatusNotFound, remove(noSuchUserID, ids[2]), "no such lead")
		assert.Equal(t, http.StatusBadRequest, remove(lead, "terakhir"))
		assert.Equal(t, before, a.lead(s.access, lead))
		assert.Equal(t, entries, a.count("SELECT count(*) FROM audit_log"))
	})

	t.Run("two people at once", func(t *testing.T) {
		lead := newLead()
		a.move(s.access, lead, at("10:00", "contacted", nil))
		event := lastEvent(a.move(s.access, lead, at("11:00", "qualified", nil)))

		lock, err := a.pool.Begin(t.Context())
		require.NoError(t, err)
		// Closing the pool waits for this connection, also when the test fails.
		t.Cleanup(func() { _ = lock.Rollback(context.WithoutCancel(t.Context())) })
		_, err = lock.Exec(t.Context(), "SELECT 1 FROM leads WHERE id = $1 FOR UPDATE", lead)
		require.NoError(t, err)
		answers := make(chan int, 2)
		for range 2 {
			go func() {
				answers <- a.do(http.MethodDelete, leadsPath+"/"+lead+"/events/"+event, nil, withAccess(s.access)).Code
			}()
		}
		require.Eventually(t, func() bool {
			return a.count("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'") == 2
		}, 20*time.Second, 20*time.Millisecond)
		require.NoError(t, lock.Rollback(t.Context()))
		codes := []int{<-answers, <-answers}
		slices.Sort(codes)
		assert.Equal(t, []int{http.StatusOK, http.StatusNotFound}, codes)

		assert.Equal(t, []any{"contacted", ten, nil, 1_000_000.0}, columnsOf(a.lead(s.access, lead)), "one move only")
		assert.Equal(t, 1, a.count("SELECT count(*) FROM audit_log WHERE action = 'lead.move_undone' AND entity_id = $1", lead))
		assert.Zero(t, a.count(driftedLeads))
	})
}

func TestPostgresUpdateLead(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website, ads := a.newSource(s.access, "Website"), a.newSource(s.access, "Iklan")
	darma, dago := a.newPartner(s.access, "Darma"), a.newPartner(s.access, "Dago")
	lead := a.newLead(s.access, website, fields{
		"contact_name": "Wahyu Prasetyo", "partner_id": darma, "value_idr": 1_000_000, "created_at": "2026-03-02T09:00", "external_id": "WEB-1",
	})
	shown := func(detail fields) []any {
		l := detail["lead"].(fields)
		var partner any
		if p, ok := l["partner"].(fields); ok {
			partner = p["name"]
		}
		return []any{l["contact_name"], l["source"].(fields)["name"], partner, l["value_idr"], l["created_at"], l["external_id"]}
	}
	entries := func() int { return a.count("SELECT count(*) FROM audit_log") }

	// One after the other on the same lead, so what is left out has to stay.
	const nine, sunday = "2026-03-02T02:00:00Z", "2026-03-01T00:00:00Z"
	for _, tt := range []struct {
		name   string
		change fields
		want   []any
	}{
		{"name", fields{"contact_name": " Rizal "}, []any{"Rizal", "Website", "Darma", 1_000_000.0, nine, "WEB-1"}},
		{"source", fields{"source_id": ads}, []any{"Rizal", "Iklan", "Darma", 1_000_000.0, nine, "WEB-1"}},
		{"partner", fields{"partner_id": dago}, []any{"Rizal", "Iklan", "Dago", 1_000_000.0, nine, "WEB-1"}},
		{"no partner", fields{"partner_id": nil}, []any{"Rizal", "Iklan", nil, 1_000_000.0, nine, "WEB-1"}},
		{"value", fields{"value_idr": 0}, []any{"Rizal", "Iklan", nil, 0.0, nine, "WEB-1"}},
		{"no value", fields{"value_idr": nil}, []any{"Rizal", "Iklan", nil, nil, nine, "WEB-1"}},
		{"created_at", fields{"created_at": "2026-03-01T09:00:00+09:00"}, []any{"Rizal", "Iklan", nil, nil, sunday, "WEB-1"}},
		{
			"everything", fields{"contact_name": "Sukma", "source_id": website, "partner_id": darma, "value_idr": 2_000_000, "created_at": "2026-03-02T09:00"},
			[]any{"Sukma", "Website", "Darma", 2_000_000.0, nine, "WEB-1"},
		},
	} {
		before := entries()
		detail := a.edit(s.access, lead, tt.change)
		assert.Equal(t, tt.want, shown(detail), tt.name)
		assert.Equal(t, detail, a.lead(s.access, lead), tt.name)
		assert.Equal(t, before+1, entries(), tt.name)
	}
	assert.Zero(t, a.count(driftedLeads))

	before, log := a.lead(s.access, lead), entries()
	for name, change := range map[string]fields{
		"nothing": {},
		"the same": {
			"contact_name": "Sukma", "source_id": website, "partner_id": darma, "value_idr": 2_000_000,
			"created_at": "2026-03-02T09:00", "contact_phone": nil,
		},
	} {
		assert.Equal(t, before, a.edit(s.access, lead, change), name)
		assert.Equal(t, log, entries(), "%s is no change", name)
	}

	for _, tt := range []struct {
		field string
		value any
		want  string
	}{
		{"contact_name", " ", "required"},
		{"contact_name", strings.Repeat("a", 121), "too_long"},
		{"contact_name", "Wahyu\nPrasetyo", "invalid"},
		{"contact_phone", "0812", "invalid_phone"},
		{"value_idr", -1, "out_of_range"},
		{"value_idr", 1_000_000_000_001, "out_of_range"},
		{"source_id", uuid.NewString(), "unknown_source"},
		{"partner_id", uuid.NewString(), "unknown_partner"},
		{"created_at", "kemarin", "invalid_time"},
		{"created_at", "2026-03-02T16:06", "in_future"},
		{"created_at", "1999-12-31T23:59", "too_old"},
	} {
		// The other field is fine, and must not change either.
		change := fields{"value_idr": 9_000_000}
		change[tt.field] = tt.value
		rec := a.do(http.MethodPatch, leadsPath+"/"+lead, change, withAccess(s.access))
		assert.Equal(t, []string{tt.field + " " + tt.want}, a.fieldCodes(rec))
	}
	missing := a.do(http.MethodPatch, leadsPath+"/"+noSuchUserID, fields{"value_idr": 1}, withAccess(s.access))
	assert.Equal(t, http.StatusNotFound, missing.Code)
	assert.Equal(t, before, a.lead(s.access, lead))
	assert.Equal(t, log, entries())

	t.Run("a phone number has the same limit as in a new lead", func(t *testing.T) {
		long := "0812-3456-7890" + strings.Repeat(" ", 27)
		require.Len(t, long, 41)
		create := fields{"contact_name": "Dewi", "source_id": website, "contact_phone": long}
		assert.Equal(t, []string{"contact_phone too_long"}, a.fieldCodes(a.post(leadsPath, s.access, create)))
		rec := a.do(http.MethodPatch, leadsPath+"/"+lead, fields{"contact_phone": long}, withAccess(s.access))
		assert.Equal(t, http.StatusUnprocessableEntity, rec.Code, "maxLength is 40")
	})
}

func TestPostgresUpdateLeadMovesTheReports(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	lead := a.newLead(s.access, a.newSource(s.access, "Website"), fields{"created_at": "2026-03-02T09:00"})
	a.move(s.access, lead, fields{"stage": "contacted", "occurred_at": "2026-03-02T10:00"})
	won := a.move(s.access, lead, fields{"stage": "won", "occurred_at": "2026-03-02T11:00", "value_idr": 3_000_000})
	// Leads, revenue, won without a value and seconds to contact of one day.
	report := func(day string) []any {
		o := a.must(http.StatusOK, a.get(analyticsPath+"overview?from="+day+"&to="+day, s.access))["current"].(fields)
		return []any{o["leads"], o["revenue_idr"], o["won_without_value"], o["median_seconds_to_contact"]}
	}
	assert.Equal(t, []any{1.0, 3_000_000.0, 0.0, 3600.0}, report("2026-03-02"))

	detail := a.edit(s.access, lead, fields{"value_idr": 4_000_000})
	assert.Equal(t, []any{"won", "2026-03-02T03:00:00Z", "2026-03-02T04:00:00Z", 4_000_000.0}, columnsOf(detail))
	assert.Equal(t, won["events"], detail["events"], "no event is added or changed")
	assert.Equal(t, []any{1.0, 4_000_000.0, 0.0, 3600.0}, report("2026-03-02"))
	a.edit(s.access, lead, fields{"value_idr": nil})
	assert.Equal(t, []any{1.0, 0.0, 1.0, 3600.0}, report("2026-03-02"))

	for _, at := range []string{"2026-03-02T10:01", "2026-03-02T10:00:01"} {
		rec := a.do(http.MethodPatch, leadsPath+"/"+lead, fields{"created_at": at}, withAccess(s.access))
		assert.Equal(t, []string{"created_at after_next"}, a.fieldCodes(rec), at)
	}
	a.edit(s.access, lead, fields{"created_at": "2026-03-02T10:00"})
	assert.Equal(t, []any{1.0, 0.0, 1.0, 0.0}, report("2026-03-02"), "at the same moment as the next event")
	assert.Zero(t, a.count(driftedLeads))

	// A minute before 1 March, so 34 hours and a minute before the first contact.
	detail = a.edit(s.access, lead, fields{"created_at": "2026-02-28T23:59"})
	assert.Equal(t, []any{"2026-02-28T16:59:00Z", "2026-03-02T03:00:00Z", "2026-03-02T04:00:00Z"}, column(detail["events"], "occurred_at"))
	assert.Equal(t, []any{0.0, 0.0, 0.0, nil}, report("2026-03-02"))
	assert.Equal(t, []any{1.0, 0.0, 1.0, 122_460.0}, report("2026-02-28"))
	assert.Zero(t, a.count(driftedLeads))
}

func TestPostgresUpdatePhoneNumber(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	a.newLead(s.access, source, fields{"contact_phone": "0812-3456-7890"})
	lead := a.newLead(s.access, source, nil)
	// The number, and how many other leads have it.
	edited := func(change fields) []any {
		detail := a.edit(s.access, lead, change)
		return []any{detail["lead"].(fields)["contact_phone"], detail["same_phone_leads"]}
	}
	stored := func() int { return a.count("SELECT count(*) FROM leads WHERE contact_phone IS NOT NULL") }

	assert.Equal(t, []any{nil, 1.0}, edited(fields{"contact_phone": "+62 812 3456 7890"}), "recognized, but not kept")
	assert.Equal(t, []any{nil, 1.0}, edited(fields{"contact_name": "Rizal"}), "left out")
	assert.Equal(t, []any{nil, 0.0}, edited(fields{"contact_phone": "0813 1111 2222"}), "another number")
	assert.Zero(t, stored())

	a.setOrg(s.access, fields{"store_contact_phones": true})
	assert.Equal(t, []any{"6281234567890", 1.0}, edited(fields{"contact_phone": "0812 3456 7890"}))
	assert.Equal(t, []any{"6281234567890", 1.0}, edited(fields{"contact_name": "Sukma"}), "left out")
	assert.Equal(t, 1, stored())

	a.setOrg(s.access, fields{"store_contact_phones": false})
	assert.Equal(t, []any{nil, 1.0}, edited(fields{"contact_phone": "0812 3456 7890"}), "typed again after the setting changed")
	assert.Zero(t, stored())
	assert.Equal(t, []any{nil, 0.0}, edited(fields{"contact_phone": nil}))
	assert.Zero(t, a.count("SELECT count(*) FROM leads WHERE id = $1 AND contact_phone_hash IS NOT NULL", lead))
	assert.NotContains(t, a.logs.String(), "81234567890")
}

func TestPostgresLeadChangesAreLogged(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website, ads := a.newSource(s.access, "Website"), a.newSource(s.access, "Iklan")
	partner := a.newPartner(s.access, "Darma")
	a.setOrg(s.access, fields{"store_contact_phones": true})
	lead := a.newLead(s.access, website, fields{
		"contact_name": "Wahyu Prasetyo", "contact_phone": "0812-3456-7890", "value_idr": 1_000_000, "created_at": "2026-03-02T09:00",
	})
	// Every entry is a minute after the one before.
	newest := func(action string) any {
		a.t.Helper()
		entry := a.must(http.StatusOK, a.get(auditPath, s.access))["items"].([]any)[0].(fields)
		assert.Equal(t, []any{action, "lead", lead, "Rizal Hutagalung"},
			[]any{entry["action"], entry["entity"], entry["entity_id"], entry["entity_name"]}, "the name it has now")
		assert.Equal(t, "Sari Wulandari", entry["actor"].(fields)["name"])
		a.now = a.now.Add(time.Minute)
		return entry["meta"]
	}

	a.now = a.now.Add(time.Minute)
	a.edit(s.access, lead, fields{
		"contact_name": "Rizal Hutagalung", "contact_phone": "0813-1111-2222", "source_id": ads, "partner_id": partner,
		"value_idr": 2_000_000, "created_at": "2026-03-01T09:00",
	})
	assert.Equal(t, fields{
		"fields":     []any{"contact_name", "contact_phone", "source_id", "partner_id", "value_idr", "created_at"},
		"source_id":  fields{"from": website, "to": ads},
		"partner_id": fields{"from": nil, "to": partner},
		"value_idr":  fields{"from": 1_000_000.0, "to": 2_000_000.0},
		"created_at": fields{"from": "2026-03-02T02:00:00Z", "to": "2026-03-01T02:00:00Z"},
	}, newest("lead.updated"))
	a.edit(s.access, lead, fields{"contact_name": "Rizal Hutagalung", "contact_phone": nil})
	assert.Equal(t, fields{"fields": []any{"contact_phone"}}, newest("lead.updated"), "only what changed")

	mover := fields{"kind": "user", "id": a.userID(ownerEmail)}
	a.undo(s.access, lead, lastEvent(a.move(s.access, lead, fields{"stage": "contacted", "occurred_at": "2026-03-02T10:00"})))
	assert.Equal(t, fields{"from": "contacted", "to": "new", "occurred_at": "2026-03-02T03:00:00Z", "moved_by": mover},
		newest("lead.move_undone"), "the value was not touched")
	a.undo(s.access, lead, lastEvent(a.move(s.access, lead, fields{"stage": "won", "occurred_at": "2026-03-02T10:00"})))
	assert.Equal(t, fields{
		"from": "won", "to": "new", "occurred_at": "2026-03-02T03:00:00Z", "moved_by": mover,
		"value_idr": fields{"from": nil, "to": 2_000_000.0},
	}, newest("lead.move_undone"))

	private := func() int {
		return a.count(`SELECT count(*) FROM audit_log
			WHERE audit_log::text ~* 'wahyu|prasetyo|rizal|hutagalung|81234567890|0812-3456-7890|81311112222|0813-1111-2222'`)
	}
	assert.Zero(t, private())
	a.must(http.StatusNoContent, a.do(http.MethodDelete, leadsPath+"/"+lead, nil, withAccess(s.access)))
	items := a.must(http.StatusOK, a.get(auditPath, s.access))["items"]
	assert.Equal(t, []any{"lead.deleted", "lead.move_undone", "lead.move_undone", "lead.updated", "lead.updated"}, column(items, "action")[:5])
	assert.Equal(t, []any{nil, nil, nil, nil, nil}, column(items, "entity_name")[:5], "the name went with the lead")
	assert.Zero(t, private())
}

// The one who undoes a move need not be the one who made it.
func TestPostgresUndoTheMoveOfAnother(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	admin := a.addMember(ownerEmail, "budi@renovasirapi.id", "admin")
	lead := a.newLead(s.access, a.newSource(s.access, "Website"), nil)

	a.undo(admin.access, lead, lastEvent(a.move(s.access, lead, fields{"stage": "contacted"})))
	assert.Equal(t, []string{a.userID("budi@renovasirapi.id") + " undid " + a.userID(ownerEmail)},
		a.texts("SELECT actor_user_id || ' undid ' || (meta->'moved_by'->>'id') FROM audit_log WHERE action = 'lead.move_undone'"))
}

func TestPostgresViewersChangeNoLeads(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	viewer := a.addMember(ownerEmail, "budi@renovasirapi.id", "viewer")
	lead := a.newLead(s.access, a.newSource(s.access, "Website"), nil)
	before := a.move(s.access, lead, fields{"stage": "contacted"})
	entries := a.count("SELECT count(*) FROM audit_log")

	rec := a.do(http.MethodPatch, leadsPath+"/"+lead, fields{"contact_name": "Diubah"}, withAccess(viewer.access))
	assert.Equal(t, http.StatusForbidden, rec.Code)
	rec = a.do(http.MethodDelete, leadsPath+"/"+lead+"/events/"+lastEvent(before), nil, withAccess(viewer.access))
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.Equal(t, before, a.lead(s.access, lead))
	assert.Equal(t, entries, a.count("SELECT count(*) FROM audit_log"))
}

func TestPostgresImportNotices(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", "External_ID,created_at,contact_name,source,contacted_at,Kota,Catatan,stage\n" +
		"WEB-1,2026-01-05 10:00,Agus,Website,2026-01-06 09:00,Bandung,,contacted\n" +
		",2026-01-05,Bambang,Website,,,,new\n" +
		",2026-01-05 10:00,Citra,Website,2026-01-05,,,contacted\n" +
		"WEB-2,2026-01-05,Dewi,Website,2026-01-06,,,contacted\n" +
		"WEB-3,2026-01-05 10:00,Eko,Website,2026-01-05 09:00,,,contacted\n" +
		",,,,,,,\n"}
	problems := func(job fields) (list []string) {
		for _, e := range job["errors"].([]any) {
			p := e.(fields)
			list = append(list, fmt.Sprint(p["row"], " ", p["field"], " ", p["code"]))
		}
		return list
	}

	preview := a.must(http.StatusOK, a.post(importsPath+"?dry_run=true", s.access, file))
	assert.Equal(t, fields{
		// Bambang and Citra. The empty line is no row.
		"rows_without_external_id": 2.0,
		// Bambang, Citra, and Dewi once although neither of her dates has a time.
		"rows_without_clock_time": 3.0,
		"ignored_columns":         []any{"Kota", "Catatan"},
		"unknown_sources":         fields{"names": []any{}, "total": 0.0},
		"unknown_partners":        fields{"names": []any{}, "total": 0.0},
	}, preview["notices"])
	// The file has no time for Citra's contact. Eko's is an hour too early.
	wrong := []string{"4 contacted_at out_of_order_midnight", "6 contacted_at out_of_order"}
	assert.Equal(t, wrong, problems(preview))

	job := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Equal(t, 3.0, job["ok_rows"])
	assert.Equal(t, wrong, problems(job))
	assert.NotContains(t, job, "notices")
	stored := a.must(http.StatusOK, a.get(importsPath+"/"+job["id"].(string), s.access))
	assert.Equal(t, job, stored)

	clean := csvFile{"rapi.csv", "external_id,created_at,contact_name,source\nWEB-9,2026-01-05 00:00,Fitri,Website\n"}
	none := fields{"names": []any{}, "total": 0.0}
	assert.Equal(t, fields{
		"rows_without_external_id": 0.0, "rows_without_clock_time": 0.0, "ignored_columns": []any{},
		"unknown_sources": none, "unknown_partners": none,
	}, a.must(http.StatusOK, a.post(importsPath+"?dry_run=true", s.access, clean))["notices"], "midnight was written down")
}
