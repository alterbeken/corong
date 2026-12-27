//go:build integration

package handler

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const contactPath = leadsPath + "/to-contact"

func (a *testAPI) put(path, access string, body any) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.do(http.MethodPut, path, body, withAccess(access))
}

func (a *testAPI) followUp(access, lead string, day any) fields {
	a.t.Helper()
	return a.must(http.StatusOK, a.put(leadsPath+"/"+lead+"/follow-up", access, fields{"follow_up_on": day}))
}

func (a *testAPI) note(access, lead, text string) fields {
	a.t.Helper()
	return a.must(http.StatusCreated, a.post(leadsPath+"/"+lead+"/notes", access, fields{"text": text}))
}

// toContact reads every page and returns "group name" of each lead.
func (a *testAPI) toContact(access, query string, limit int) []string {
	a.t.Helper()
	found := []string{}
	for cursor := ""; ; {
		page := a.must(http.StatusOK, a.get(fmt.Sprintf("%s?limit=%d&cursor=%s&%s", contactPath, limit, cursor, query), access))
		for _, item := range page["items"].([]any) {
			item := item.(fields)
			found = append(found, item["group"].(string)+" "+item["lead"].(fields)["contact_name"].(string))
		}
		if page["next_cursor"] == nil {
			return found
		}
		cursor = page["next_cursor"].(string)
	}
}

func (a *testAPI) names(access, query string) []string {
	a.t.Helper()
	found := []string{}
	for _, item := range a.must(http.StatusOK, a.get(leadsPath+"?limit=100&"+query, access))["items"].([]any) {
		found = append(found, item.(fields)["contact_name"].(string))
	}
	return found
}

// It is 2 March, 16:00 in Jakarta. 30 days ago is 31 January and 7 days ago 23 February,
// both as whole days on the clocks there.
func TestPostgresLeadsToContact(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	other := a.register("budi@biliar88.id", "Biliar 88")
	a.newLead(other.access, a.newSource(other.access, "Website"), nil)
	website, ads := a.newSource(s.access, "Website"), a.newSource(s.access, "Iklan")
	partner := a.newPartner(s.access, "Darma")

	empty := a.must(http.StatusOK, a.get(contactPath+"/counts", a.register("dewi@kliniksehat.id", "Klinik Sehat").access))
	assert.Equal(t, fields{"due": 0.0, "new": 0.0, "quiet": 0.0, "new_over_30": 0.0, "quiet_over_30": 0.0, "any_leads": false}, empty)

	ids := map[string]string{}
	add := func(name, source, came string, moves ...string) {
		ids[name] = a.newLead(s.access, source, fields{"contact_name": name, "created_at": came})
		for _, move := range moves {
			stage, at, _ := strings.Cut(move, " ")
			body := fields{"stage": stage, "occurred_at": at}
			if stage == "lost" {
				body["was_contacted"] = false
			}
			a.move(s.access, ids[name], body)
		}
	}
	add("baru sekarang", website, "")
	add("baru hari ke-30", website, "2026-01-31T00:00")
	add("baru hari ke-31", website, "2026-01-30T23:59:59")
	add("baru janji besok", website, "2026-01-05T09:00")
	add("baru janji hari ini", website, "2026-01-05T09:00")
	add("diam hari ke-6", website, "2026-02-01T09:00", "contacted 2026-02-24T00:00")
	add("diam hari ke-7", ads, "2026-02-01T09:00", "contacted 2026-02-23T23:59")
	add("diam hari ke-30", website, "2026-01-05T09:00", "contacted 2026-01-10T09:00", "proposal 2026-01-31T00:00")
	add("diam hari ke-31", website, "2026-01-05T09:00", "qualified 2026-01-30T23:59")
	add("diam bercatatan", website, "2026-01-05T09:00", "contacted 2026-01-06T09:00")
	add("diam terlambat", website, "2026-01-05T09:00", "contacted 2026-01-06T09:00")
	add("diam janji nanti", website, "2026-02-01T09:00", "contacted 2026-02-02T09:00")
	add("menang", website, "2026-02-01T09:00", "won 2026-02-02T09:00")
	add("tidak jadi", website, "2026-02-01T09:00", "lost 2026-02-02T09:00")
	a.edit(s.access, ids["diam hari ke-7"], fields{"partner_id": partner})
	a.followUp(s.access, ids["baru janji besok"], "2026-03-03")
	a.followUp(s.access, ids["baru janji hari ini"], "2026-03-02")
	a.followUp(s.access, ids["diam janji nanti"], "2026-03-20")
	a.note(s.access, ids["diam bercatatan"], "Masih pikir-pikir")
	// Nobody can pick a day that is over, but every day becomes one.
	a.exec("UPDATE leads SET follow_up_on = '2026-02-20' WHERE contact_name = 'diam terlambat'")
	// An API from before there were follow-ups leaves them on leads that it closes.
	a.exec("UPDATE leads SET follow_up_on = '2026-02-20' WHERE contact_name = 'menang'")

	want := []string{
		"due diam terlambat", "due baru janji hari ini",
		"new baru hari ke-30", "new baru sekarang",
		"quiet diam hari ke-30", "quiet diam hari ke-7",
	}
	for limit := 1; limit <= 7; limit++ {
		assert.Equal(t, want, a.toContact(s.access, "", limit), "%d per page", limit)
	}
	counts := func(query string) fields {
		return a.must(http.StatusOK, a.get(contactPath+"/counts?"+query, s.access))
	}
	assert.Equal(t, fields{"due": 2.0, "new": 2.0, "quiet": 2.0, "new_over_30": 1.0, "quiet_over_30": 1.0, "any_leads": true}, counts(""))
	assert.Equal(t, []string{"quiet diam hari ke-7"}, a.toContact(s.access, "source_id="+ads, 50))
	assert.Equal(t, []string{"quiet diam hari ke-7"}, a.toContact(s.access, "partner_id="+partner, 50))
	assert.Equal(t, fields{"due": 0.0, "new": 0.0, "quiet": 1.0, "new_over_30": 0.0, "quiet_over_30": 0.0, "any_leads": true}, counts("source_id="+ads))
	for _, sort := range []string{"created_at", "-created_at", "waiting"} {
		assert.Equal(t, []string{"baru hari ke-31"}, a.names(s.access, "over_30=new&sort="+sort), sort)
		assert.Equal(t, []string{"diam hari ke-31"}, a.names(s.access, "over_30=quiet&sort="+sort), sort)
	}
	page := a.must(http.StatusOK, a.get(contactPath, s.access))["items"].([]any)
	assert.Equal(t, []any{"2026-02-20", "2026-03-02", nil, nil, nil, nil}, column(columnOf(page, "lead"), "follow_up_on"))
	assert.Equal(t, []any{nil, nil, nil, nil, "2026-01-30T17:00:00Z", "2026-02-23T16:59:00Z"}, column(page, "last_activity_at"))
	won := a.lead(s.access, ids["menang"])["lead"].(fields)
	assert.Nil(t, won["follow_up_on"], "nobody has to call a lead that was won")

	// 23:59:59 in Jakarta is still the same day, and a second later it is not.
	a.now = time.Date(2026, 3, 2, 16, 59, 59, 0, time.UTC)
	s = a.signedIn(a.login(ownerEmail, testPassword))
	assert.Equal(t, want, a.toContact(s.access, "", 50))
	a.now = a.now.Add(time.Second)
	assert.Equal(t, []string{
		"due diam terlambat", "due baru janji hari ini", "due baru janji besok",
		"new baru sekarang", "quiet diam hari ke-7", "quiet diam hari ke-6",
	}, a.toContact(s.access, "", 50))
	assert.Equal(t, fields{"due": 3.0, "new": 1.0, "quiet": 2.0, "new_over_30": 2.0, "quiet_over_30": 2.0, "any_leads": true}, counts(""))

	// In another timezone it is still the day before.
	a.setOrg(s.access, fields{"timezone": "America/New_York"})
	assert.NotContains(t, a.toContact(s.access, "", 50), "due baru janji besok")

	for _, cursor := range []string{"abc", a.must(http.StatusOK, a.get(leadsPath+"?limit=1&sort=waiting", s.access))["next_cursor"].(string)} {
		rec := a.get(contactPath+"?cursor="+cursor, s.access)
		assert.Less(t, rec.Code, 500)
	}
	next := a.must(http.StatusOK, a.get(contactPath+"?limit=1", s.access))["next_cursor"].(string)
	assert.Equal(t, []string{"cursor invalid"}, a.fieldCodes(a.get(leadsPath+"?cursor="+next, s.access)), "a place in another list")
}

// importReport is the result of an import as it was when it came in, without what
// happened to its leads since.
func (a *testAPI) importReport(access, id string) fields {
	a.t.Helper()
	job := a.must(http.StatusOK, a.get(importsPath+"/"+id, access))
	require.Contains(a.t, job, "leads_left")
	require.Contains(a.t, job, "leads_worked_on")
	delete(job, "leads_left")
	delete(job, "leads_worked_on")
	return job
}

func columnOf(items []any, name string) []any {
	found := make([]any, len(items))
	for i, item := range items {
		found[i] = item.(fields)[name]
	}
	return found
}

func (a *testAPI) exec(sql string, args ...any) {
	a.t.Helper()
	done, err := a.pool.Exec(a.t.Context(), sql, args...)
	require.NoError(a.t, err)
	require.Positive(a.t, done.RowsAffected())
}

func TestPostgresFollowUpDays(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website := a.newSource(s.access, "Website")
	day := func(detail fields) any { return detail["lead"].(fields)["follow_up_on"] }
	path := func(lead string) string { return leadsPath + "/" + lead + "/follow-up" }

	lead := a.newLead(s.access, website, fields{"created_at": "2026-02-20T09:00"})
	assert.Nil(t, day(a.lead(s.access, lead)))
	assert.Equal(t, "2026-03-02", day(a.followUp(s.access, lead, "2026-03-02")), "today")
	assert.Equal(t, "2027-03-02", day(a.followUp(s.access, lead, "2027-03-02")))
	assert.Equal(t, []string{"follow_up_on in_past"}, a.fieldCodes(a.put(path(lead), s.access, fields{"follow_up_on": "2026-03-01"})))
	assert.Equal(t, []string{"follow_up_on too_far"}, a.fieldCodes(a.put(path(lead), s.access, fields{"follow_up_on": "2027-03-03"})))
	assert.Equal(t, http.StatusBadRequest, a.put(path(lead), s.access, fields{"follow_up_on": "besok"}).Code)
	assert.Equal(t, "2027-03-02", day(a.lead(s.access, lead)), "a refused day changes nothing")
	assert.Nil(t, day(a.followUp(s.access, lead, nil)))

	// Midnight in Jakarta is 17:00 UTC.
	a.now = time.Date(2026, 3, 2, 17, 0, 0, 0, time.UTC)
	s = a.signedIn(a.login(ownerEmail, testPassword))
	assert.Equal(t, []string{"follow_up_on in_past"}, a.fieldCodes(a.put(path(lead), s.access, fields{"follow_up_on": "2026-03-02"})))

	a.followUp(s.access, lead, "2026-03-04")
	assert.Equal(t, "2026-03-04", day(a.move(s.access, lead, fields{"stage": "contacted"})), "a move keeps a later day")
}

func TestPostgresMovesAndFollowUps(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website := a.newSource(s.access, "Website")
	day := func(detail fields) any { return detail["lead"].(fields)["follow_up_on"] }

	for name, tc := range map[string]struct {
		day   string
		move  fields
		after any
	}{
		"contacted on the day":    {"2026-03-02", fields{"stage": "contacted"}, nil},
		"contacted before it":     {"2026-03-03", fields{"stage": "contacted"}, "2026-03-03"},
		"written down afterwards": {"2026-03-02", fields{"stage": "contacted", "occurred_at": "2026-03-01T09:00"}, "2026-03-02"},
		"won":                     {"2026-03-09", fields{"stage": "won"}, nil},
		"lost at once":            {"2026-03-09", fields{"stage": "lost", "was_contacted": true}, nil},
	} {
		t.Run(name, func(t *testing.T) {
			lead := a.newLead(s.access, website, fields{"created_at": "2026-02-20T09:00"})
			a.followUp(s.access, lead, tc.day)
			moved := a.move(s.access, lead, tc.move)
			assert.Equal(t, tc.after, day(moved))
			assert.Equal(t, tc.day, day(a.undo(s.access, lead, lastEvent(moved))), "undoing brings it back")
		})
	}

	t.Run("a day picked after the move stays", func(t *testing.T) {
		lead := a.newLead(s.access, website, nil)
		a.followUp(s.access, lead, "2026-03-02")
		moved := a.move(s.access, lead, fields{"stage": "contacted"})
		a.followUp(s.access, lead, "2026-03-20")
		assert.Equal(t, "2026-03-20", day(a.undo(s.access, lead, lastEvent(moved))))
	})
	t.Run("none for a lead that is over", func(t *testing.T) {
		lead := a.newLead(s.access, website, nil)
		a.move(s.access, lead, fields{"stage": "won"})
		assert.Equal(t, http.StatusConflict, a.put(leadsPath+"/"+lead+"/follow-up", s.access, fields{"follow_up_on": "2026-03-09"}).Code)
	})
}

func TestPostgresNotes(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	signedIn := a.everyRole()
	owner, admin, viewer := signedIn["owner"].access, signedIn["admin"].access, signedIn["viewer"].access
	website := a.newSource(owner, "Website")
	lead, another := a.newLead(owner, website, nil), a.newLead(owner, website, nil)
	notes := func(lead string) string { return leadsPath + "/" + lead + "/notes" }

	const markup = "RAHASIA <script>alert(1)</script>"
	a.note(owner, lead, " Minta contoh\r\nwarna ")
	a.now = a.now.Add(time.Minute)
	detail := a.note(admin, lead, markup)
	assert.Equal(t, []any{"Minta contoh\nwarna", markup}, column(detail["notes"], "text"), "as it was written")
	assert.Equal(t, []any{"2026-03-02T09:00:00Z", "2026-03-02T09:01:00Z"}, column(detail["notes"], "created_at"))
	assert.Equal(t, detail["notes"], a.lead(viewer, lead)["notes"], "a viewer reads them")
	assert.Empty(t, a.lead(owner, another)["notes"])

	for text, want := range map[string]string{"": "text required", " \n": "text required", strings.Repeat("a", 1001): "text too_long", "a\x00": "text invalid"} {
		assert.Equal(t, []string{want}, a.fieldCodes(a.post(notes(lead), owner, fields{"text": text})))
	}
	a.note(owner, another, strings.Repeat("é", 1000))
	assert.Equal(t, http.StatusForbidden, a.post(notes(lead), viewer, fields{"text": "x"}).Code)

	id := column(detail["notes"], "id")[1].(string)
	remove := func(access, lead string) int {
		return a.do(http.MethodDelete, notes(lead)+"/"+id, nil, withAccess(access)).Code
	}
	assert.Equal(t, http.StatusForbidden, remove(viewer, lead))
	assert.Equal(t, http.StatusNotFound, remove(owner, another), "a note of another lead")
	assert.Equal(t, http.StatusOK, remove(owner, lead), "an owner deletes that of an admin")
	assert.Equal(t, http.StatusNotFound, remove(owner, lead))

	log := a.get("/api/v1/org/audit-log", owner).Body.String()
	assert.Contains(t, log, "lead.note_deleted")
	assert.NotContains(t, log, "RAHASIA")
	assert.NotContains(t, a.logs.String(), "RAHASIA")
	assert.NotContains(t, a.get(exportPath, owner).Body.String(), "Minta contoh")

	a.must(http.StatusNoContent, a.do(http.MethodDelete, leadsPath+"/"+lead, nil, withAccess(owner)))
	assert.Equal(t, 1, a.count("SELECT count(*) FROM lead_notes"), "they go with their lead")
}

func TestPostgresLostReasons(t *testing.T) {
	t.Parallel()
	r := newReportAPI(t)
	a, access := r.testAPI, r.access
	lose := func(lead string, body fields) *httptest.ResponseRecorder {
		body["stage"], body["was_contacted"] = "lost", false
		return a.post(leadsPath+"/"+lead+"/events", access, body)
	}
	find := func(name string) string {
		return a.texts("SELECT l.id::text FROM leads l JOIN organizations o ON o.id = l.org_id WHERE l.contact_name = $1 AND o.slug = 'renovasi-rapi'", name)[0]
	}
	last := func(detail fields) []any {
		event := detail["events"].([]any)[len(detail["events"].([]any))-1].(fields)
		return []any{event["lost_reason"], event["lost_reason_text"]}
	}

	open := find("L7")
	for want, body := range map[string]fields{
		"lost_reason unknown_reason":  {"lost_reason": "none"},
		"lost_reason_text only_other": {"lost_reason": "price", "lost_reason_text": "x"},
		"lost_reason_text too_long":   {"lost_reason": "other", "lost_reason_text": strings.Repeat("x", 101)},
	} {
		assert.Equal(t, []string{want}, a.fieldCodes(lose(open, body)))
	}
	rec := a.post(leadsPath+"/"+open+"/events", access, fields{"stage": "contacted", "lost_reason": "price"})
	assert.Equal(t, []string{"lost_reason not_lost"}, a.fieldCodes(rec))
	assert.Equal(t, []any{nil, nil}, last(a.must(http.StatusCreated, lose(open, fields{}))), "optional in the API")
	undone := a.undo(access, open, lastEvent(a.lead(access, open)))
	assert.Equal(t, "new", undone["lead"].(fields)["stage"])
	detail := a.must(http.StatusCreated, lose(open, fields{"lost_reason": "other", "lost_reason_text": " pindah kota "}))
	assert.Equal(t, []any{"other", "pindah kota"}, last(detail))
	a.undo(access, open, lastEvent(detail))
	assert.Equal(t, []any{nil, nil}, last(a.must(http.StatusCreated, lose(open, fields{}))), "undoing took the reason away")

	// Filled in later. The entry in the log does not say what.
	early := find("L5")
	assert.Equal(t, []any{"no_reply", nil}, last(a.edit(access, early, fields{"lost_reason": "no_reply"})))
	assert.Equal(t, []any{"other", "RAHASIA"}, last(a.edit(access, early, fields{"lost_reason": "other", "lost_reason_text": "RAHASIA"})))
	assert.Equal(t, []any{"other", "RAHASIA"}, last(a.edit(access, early, fields{"contact_name": "L5b"})), "left out it stays")
	assert.Equal(t, []any{nil, nil}, last(a.edit(access, early, fields{"lost_reason": nil})))
	a.edit(access, early, fields{"lost_reason": "price"})
	assert.Equal(t, []string{"lost_reason not_lost"},
		a.fieldCodes(a.do(http.MethodPatch, leadsPath+"/"+find("L1"), fields{"lost_reason": "price"}, withAccess(access))))
	log := a.get("/api/v1/org/audit-log", access).Body.String()
	assert.Contains(t, log, `"lost_reason"`)
	assert.NotContains(t, log, "RAHASIA")

	// L2 was imported without a reason, L5b has a price, L7 none, P2 is of the period before.
	a.edit(access, find("P2"), fields{"lost_reason": "only_asking"})
	for _, query := range []string{march, "from=2026-01-01&to=2026-03-31", march + "&source_id=" + r.sources["WhatsApp"], march + "&partner_id=" + r.partner["Cimahi"]} {
		report := r.report("lost-reasons?" + query)
		assert.Equal(t, r.report("overview?" + query)["current"].(fields)["lost"], report["lost"], query)
		sum := 0.0
		for _, item := range report["reasons"].([]any) {
			reason, leads := item.(fields)["reason"].(string), item.(fields)["leads"].(float64)
			sum += leads
			assert.Len(t, a.names(access, "stage=lost&lost_reason="+reason+"&"+query), int(leads), "%s %s", query, reason)
		}
		assert.Equal(t, report["lost"], sum, query)
	}
	assert.Equal(t, []any{fields{"reason": "none", "leads": 2.0}, fields{"reason": "price", "leads": 1.0}}, r.report("lost-reasons?" + march)["reasons"])
	assert.Equal(t, []any{}, r.report("lost-reasons?from=2025-01-01&to=2025-01-31")["reasons"])
}

func TestPostgresImportedReasons(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	const header = "created_at,contact_name,source,lost_at,lost_reason,follow_up_on\n"
	job := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", header +
		"2026-02-01 09:00,Agus,Website,2026-02-02 09:00,harga,\n" +
		"2026-02-01 09:00,Bambang,Website,2026-02-02 09:00,Terlalu mahal,\n" +
		"2026-02-01 09:00,Citra,Website,,Harga,\n" +
		"2026-02-01 09:00,Dewi,Website,2026-02-02 09:00,,\n"}))
	var problems []string
	for _, e := range job["errors"].([]any) {
		e := e.(fields)
		problems = append(problems, fmt.Sprintf("%v %v %v", e["row"], e["field"], e["code"]))
	}
	assert.Equal(t, []string{"3 lost_reason unknown_reason", "4 lost_reason not_lost"}, problems)
	assert.Equal(t, []string{"Agus price", "Dewi -"}, a.texts(`
		SELECT l.contact_name || ' ' || COALESCE(e.lost_reason, '-') FROM leads l JOIN lead_events e ON e.lead_id = l.id WHERE e.stage_to = 'lost' ORDER BY 1`))

	ignored := func(day string) any {
		preview := a.must(http.StatusOK, a.post(importsPath+"?dry_run=true", s.access, csvFile{"lain.csv", header + "2026-02-01 09:00,Eko,Website,,," + day + "\n"}))
		return preview["notices"].(fields)["ignored_columns"]
	}
	assert.Equal(t, []any{}, ignored(""))
	assert.Equal(t, []any{"follow_up_on"}, ignored("2026-03-09"), "worth a word only if it has a day")
}

func TestPostgresDeleteTheLeadsOfAnImport(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	signedIn := a.everyRole()
	owner, viewer := signedIn["owner"].access, signedIn["viewer"].access
	website := a.newSource(owner, "Website")
	kept := a.newLead(owner, website, nil)
	file := csvFile{"prospek.csv", "created_at,contact_name,source,contacted_at\n" +
		"2026-02-01 09:00,Agus,Website,2026-02-01 10:00\n2026-02-01 09:00,Bambang,Website,\n2026-02-01 09:00,Citra,Website,\n" +
		"2026-02-01 09:00,Dewi,Website,\n2026-02-01 09:00,Eko,Website,\n"}
	id := a.must(http.StatusCreated, a.post(importsPath, owner, file))["id"].(string)
	left := func() []any {
		job := a.must(http.StatusOK, a.get(importsPath+"/"+id, owner))
		return []any{job["leads_left"], job["leads_worked_on"], job["ok_rows"]}
	}
	lead := func(name string) string {
		return a.texts("SELECT id::text FROM leads WHERE contact_name = $1", name)[0]
	}
	remove := func(access string) *httptest.ResponseRecorder {
		return a.do(http.MethodDelete, importsPath+"/"+id+"/leads", nil, withAccess(access))
	}
	assert.Equal(t, []any{5.0, 0.0, 5.0}, left(), "a stage from the file is not work of anybody")
	moved := a.move(owner, lead("Bambang"), fields{"stage": "contacted"})
	a.note(owner, lead("Citra"), "Teman Bu Ratna")
	a.note(owner, lead("Bambang"), "Dua kali terhitung satu")
	a.followUp(owner, lead("Dewi"), "2026-03-09")
	assert.Equal(t, []any{5.0, 3.0, 5.0}, left())
	a.undo(owner, lead("Bambang"), lastEvent(moved))
	a.must(http.StatusNoContent, a.do(http.MethodDelete, leadsPath+"/"+lead("Eko"), nil, withAccess(owner)))
	assert.Equal(t, []any{4.0, 3.0, 5.0}, left())

	assert.Equal(t, http.StatusForbidden, remove(viewer).Code)
	assert.Equal(t, []any{4.0, 3.0, 5.0}, left())
	assert.Equal(t, fields{"deleted": 4.0}, a.must(http.StatusOK, remove(signedIn["admin"].access)))
	assert.Equal(t, fields{"deleted": 0.0}, a.must(http.StatusOK, remove(owner)), "once more changes nothing")
	assert.Equal(t, []any{0.0, 0.0, 5.0}, left())
	assert.Equal(t, []string{kept}, a.texts("SELECT id::text FROM leads"))
	assert.Equal(t, 0, a.count("SELECT count(*) FROM lead_notes"))
	assert.Equal(t, 1, a.count("SELECT count(*) FROM lead_events"))

	entries := a.must(http.StatusOK, a.get("/api/v1/org/audit-log", owner))["items"].([]any)
	entry := entries[0].(fields)
	assert.Equal(t, []any{"import.leads_deleted", "prospek.csv", fields{"leads": 4.0, "worked_on": 3.0}}, []any{entry["action"], entry["entity_name"], entry["meta"]})
	assert.Equal(t, 1, a.count("SELECT count(*) FROM audit_log WHERE action = 'import.leads_deleted'"))
	again := a.must(http.StatusCreated, a.post(importsPath, owner, file))
	assert.Equal(t, 5.0, again["ok_rows"], "the file can be imported again")
}
