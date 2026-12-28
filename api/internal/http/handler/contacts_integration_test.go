//go:build integration

package handler

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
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
		assert.Equal(t, []string{"cursor invalid"}, a.fieldCodes(a.get(contactPath+"?cursor="+cursor, s.access)))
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
	assert.Equal(t, []string{"follow_up_on required"}, a.fieldCodes(a.put(path(lead), s.access, fields{"follow_up": nil})), "misspelled")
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
	t.Run("a day removed after the move does not come back", func(t *testing.T) {
		lead := a.newLead(s.access, website, nil)
		a.followUp(s.access, lead, "2026-03-02")
		moved := a.move(s.access, lead, fields{"stage": "contacted"})
		a.followUp(s.access, lead, "2026-03-20")
		a.followUp(s.access, lead, nil)
		assert.Nil(t, day(a.undo(s.access, lead, lastEvent(moved))))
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
	// Whom to contact has the start of the last one, for everyone who may read notes.
	a.exec("UPDATE leads SET created_at = created_at - interval '1 hour' WHERE id = $1", lead)
	contacts := a.must(http.StatusOK, a.get(contactPath, viewer))["items"].([]any)
	assert.Equal(t, []any{
		fields{"text": markup, "created_at": "2026-03-02T09:01:00Z"},
		fields{"text": strings.Repeat("é", 200), "created_at": "2026-03-02T09:01:00Z"},
	}, columnOf(contacts, "last_note"))
	assert.Equal(t, http.StatusForbidden, a.post(notes(lead), viewer, fields{"text": "x"}).Code)

	id := column(detail["notes"], "id")[1].(string)
	remove := func(access, lead string) int {
		return a.do(http.MethodDelete, notes(lead)+"/"+id, nil, withAccess(access)).Code
	}
	assert.Equal(t, http.StatusForbidden, remove(viewer, lead))
	assert.Equal(t, http.StatusNotFound, remove(owner, another), "a note of another lead")
	assert.Equal(t, http.StatusOK, remove(owner, lead), "an owner deletes that of an admin")
	assert.Equal(t, http.StatusNotFound, remove(owner, lead))
	contacts = a.must(http.StatusOK, a.get(contactPath, owner))["items"].([]any)
	assert.Equal(t, "Minta contoh\nwarna", contacts[0].(fields)["last_note"].(fields)["text"], "the one before it")
	a.exec("DELETE FROM lead_notes WHERE lead_id = $1", another)
	contacts = a.must(http.StatusOK, a.get(contactPath, owner))["items"].([]any)
	assert.Nil(t, contacts[1].(fields)["last_note"])
	a.note(owner, another, "Sudah dibalas")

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
		"2026-02-01 09:00,Dewi,Website,2026-02-02 09:00,,\n" +
		"2026-02-01 09:00,Eko,Website,2026-02-02 09:00,Harga: mahal,\n" +
		"2026-02-01 09:00,Fajar,Website,2026-02-02 09:00,Lainnya: " + strings.Repeat("a", 101) + ",\n"}))
	var problems []string
	for _, e := range job["errors"].([]any) {
		e := e.(fields)
		problems = append(problems, fmt.Sprintf("%v %v %v", e["row"], e["field"], e["code"]))
	}
	assert.Equal(t, []string{"3 lost_reason unknown_reason", "4 lost_reason not_lost", "6 lost_reason unknown_reason", "7 lost_reason too_long"}, problems)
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
	a.move(owner, lead("Citra"), fields{"stage": "won", "value_idr": nil})
	a.note(owner, lead("Bambang"), "Dua kali terhitung satu")
	a.followUp(owner, lead("Dewi"), "2026-03-09")
	assert.Equal(t, []any{5.0, 3.0, 5.0}, left())
	a.edit(owner, lead("Agus"), fields{"contact_name": "Agus"})
	assert.Equal(t, []any{5.0, 3.0, 5.0}, left(), "nothing was corrected")
	a.edit(owner, lead("Agus"), fields{"value_idr": 5_000_000})
	a.edit(owner, kept, fields{"value_idr": 5_000_000})
	assert.Equal(t, []any{5.0, 4.0, 5.0}, left(), "a correction would be lost as well")
	a.undo(owner, lead("Bambang"), lastEvent(moved))
	a.must(http.StatusNoContent, a.do(http.MethodDelete, leadsPath+"/"+lead("Eko"), nil, withAccess(owner)))
	assert.Equal(t, []any{4.0, 4.0, 5.0}, left())

	assert.Equal(t, http.StatusForbidden, remove(viewer).Code)
	assert.Equal(t, []any{4.0, 4.0, 5.0}, left())
	assert.Equal(t, fields{"deleted": 4.0}, a.must(http.StatusOK, remove(signedIn["admin"].access)))
	assert.Equal(t, fields{"deleted": 0.0}, a.must(http.StatusOK, remove(owner)), "once more changes nothing")
	assert.Equal(t, []any{0.0, 0.0, 5.0}, left())
	assert.Equal(t, []string{kept}, a.texts("SELECT id::text FROM leads"))
	assert.Equal(t, 0, a.count("SELECT count(*) FROM lead_notes"))
	assert.Equal(t, 1, a.count("SELECT count(*) FROM lead_events"))

	entries := a.must(http.StatusOK, a.get("/api/v1/org/audit-log", owner))["items"].([]any)
	entry := entries[0].(fields)
	assert.Equal(t, []any{"import.leads_deleted", "prospek.csv", fields{"leads": 4.0, "worked_on": 4.0, "won": 1.0}}, []any{entry["action"], entry["entity_name"], entry["meta"]})
	assert.Equal(t, 1, a.count("SELECT count(*) FROM audit_log WHERE action = 'import.leads_deleted'"))
	again := a.must(http.StatusCreated, a.post(importsPath, owner, file))
	assert.Equal(t, 5.0, again["ok_rows"], "the file can be imported again")
}

// Nothing is left on the lead that tells: it only has fewer events than the file gave it.
func TestPostgresAnUndoneMoveOfAFileIsWork(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	id := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", "created_at,contact_name,source,won_at\n" +
		"2026-02-01 09:00,Agus,Website,2026-02-01 10:00\n2026-02-01 09:00,Bambang,Website,2026-02-01 10:00\n"}))["id"].(string)
	lead := a.leadIDs(s.access, id)[0]
	a.undo(s.access, lead, lastEvent(a.lead(s.access, lead)))
	assert.Equal(t, 1.0, a.must(http.StatusOK, a.get(importsPath+"/"+id, s.access))["leads_worked_on"])
}

// Without it the page of a first large import took half a minute, and deleting its leads failed.
func TestPostgresPlansWithTheRowsOfALargeImport(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	content := "created_at,contact_name,source\n" + strings.Repeat("2026-02-01 09:00,Agus,Website\n", 1000)
	a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", content}))
	assert.Equal(t, 1000, a.count("SELECT reltuples::int FROM pg_class WHERE oid = 'leads'::regclass"))
	assert.Equal(t, 1000, a.count("SELECT reltuples::int FROM pg_class WHERE oid = 'lead_events'::regclass"))
}

// Midnight on other clocks. New York has only 23 hours on 8 March 2026.
func TestPostgresLeadsToContactOnOtherClocks(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	for i, tc := range []struct {
		name, timezone, now string
		// When the day 30 days ago began, and when the day 7 days ago ended.
		from, to string
		today    string
	}{
		{"midnight in Makassar", "Asia/Makassar", "2026-03-01T16:00:00Z", "2026-01-30T16:00:00Z", "2026-02-23T16:00:00Z", "2026-03-02"},
		{"a second before", "Asia/Makassar", "2026-03-01T15:59:59Z", "2026-01-29T16:00:00Z", "2026-02-22T16:00:00Z", "2026-03-01"},
		{"7 days after the short day", "America/New_York", "2026-03-15T04:00:00Z", "2026-02-13T05:00:00Z", "2026-03-09T04:00:00Z", "2026-03-15"},
		{"a second before that", "America/New_York", "2026-03-15T03:59:59Z", "2026-02-12T05:00:00Z", "2026-03-08T05:00:00Z", "2026-03-14"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			at := func(text string) time.Time {
				parsed, err := time.Parse(time.RFC3339, text)
				require.NoError(t, err)
				return parsed
			}
			a.now = at(tc.now)
			s := a.register(fmt.Sprintf("jam%d@contoh.id", i), fmt.Sprint("Usaha ", i))
			a.setOrg(s.access, fields{"timezone": tc.timezone})
			website := a.newSource(s.access, "Website")
			before := func(text string) string { return at(text).Add(-time.Second).Format(time.RFC3339) }
			add := func(name, came, contacted string) string {
				lead := a.newLead(s.access, website, fields{"contact_name": name, "created_at": came})
				if contacted != "" {
					a.move(s.access, lead, fields{"stage": "contacted", "occurred_at": contacted})
				}
				return lead
			}
			add("baru 30", tc.from, "")
			add("baru 31", before(tc.from), "")
			add("diam 30", "2026-01-05T00:00:00Z", tc.from)
			add("diam 31", "2026-01-05T00:00:00Z", before(tc.from))
			add("diam 7", "2026-01-05T00:00:00Z", before(tc.to))
			add("diam 6", "2026-01-05T00:00:00Z", tc.to)
			promised, later := add("hari ini", tc.now, ""), add("besok", tc.now, "")
			a.followUp(s.access, promised, tc.today)
			tomorrow, err := time.Parse(time.DateOnly, tc.today)
			require.NoError(t, err)
			a.followUp(s.access, later, tomorrow.AddDate(0, 0, 1).Format(time.DateOnly))
			yesterday := fields{"follow_up_on": tomorrow.AddDate(0, 0, -1).Format(time.DateOnly)}
			assert.Equal(t, []string{"follow_up_on in_past"}, a.fieldCodes(a.put(leadsPath+"/"+later+"/follow-up", s.access, yesterday)))

			assert.Equal(t, []string{"due hari ini", "new baru 30", "quiet diam 30", "quiet diam 7"}, a.toContact(s.access, "", 2))
			assert.Equal(t, fields{"due": 1.0, "new": 1.0, "quiet": 2.0, "new_over_30": 1.0, "quiet_over_30": 1.0, "any_leads": true},
				a.must(http.StatusOK, a.get(contactPath+"/counts", s.access)))
			assert.Equal(t, []string{"baru 31"}, a.names(s.access, "over_30=new"))
			assert.Equal(t, []string{"diam 31"}, a.names(s.access, "over_30=quiet"))
		})
	}
}

// Every mix of stage, age, follow-up day and note, imported with the same time of day, so
// many leads share the very same moment. The name says what a lead is.
func TestPostgresEveryLeadIsInOneGroup(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")

	want := map[string][]string{}
	var file strings.Builder
	file.WriteString("created_at,contact_name,source,contacted_at,proposal_at,lost_at\n")
	for _, stage := range []string{"new", "contacted", "proposal", "lost"} {
		for _, age := range []int{40, 31, 30, 7, 6, 0} {
			for _, day := range []string{"", "-1", "0", "1"} {
				for _, noted := range []string{"", "31", "30", "7", "6"} {
					notedAgo := 1000
					if noted != "" {
						_, err := fmt.Sscan(noted, &notedAgo)
						require.NoError(t, err)
						if notedAgo > age {
							continue
						}
					}
					name := fmt.Sprintf("%s/%d/%s/%s", stage, age, day, noted)
					at := time.Date(2026, 3, 2-age, 12, 0, 0, 0, time.UTC).Format("2006-01-02 15:04")
					cells := map[string]string{stage: at}
					fmt.Fprintf(&file, "%s,%s,Website,%s,%s,%s\n", at, name, cells["contacted"], cells["proposal"], cells["lost"])

					quiet, group := min(age, notedAgo), "nobody"
					switch {
					case stage == "lost" || day == "1":
					case day != "":
						group = "due"
					case stage == "new" && age <= 30:
						group = "new"
					case stage == "new":
						group = "new_over_30"
					case quiet > 30:
						group = "quiet_over_30"
					case quiet >= 7:
						group = "quiet"
					}
					want[group] = append(want[group], name)
				}
			}
		}
	}
	job := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", file.String()}))
	require.Empty(t, job["errors"])
	a.exec("UPDATE leads SET follow_up_on = date '2026-03-02' + split_part(contact_name, '/', 3)::int WHERE split_part(contact_name, '/', 3) <> ''")
	a.exec(`INSERT INTO lead_notes (org_id, lead_id, body, created_by, created_at)
		SELECT l.org_id, l.id, 'x', u.id, (date '2026-03-02' - split_part(l.contact_name, '/', 4)::int + time '12:00') AT TIME ZONE 'Asia/Jakarta'
		FROM leads l, users u WHERE split_part(l.contact_name, '/', 4) <> ''`)

	counts := a.must(http.StatusOK, a.get(contactPath+"/counts", s.access))
	all := a.toContact(s.access, "", 100)
	found, order := map[string][]string{}, []string{}
	for _, one := range all {
		group, name, _ := strings.Cut(one, " ")
		if len(order) == 0 || order[len(order)-1] != group {
			order = append(order, group)
		}
		found[group] = append(found[group], name)
	}
	assert.Equal(t, []string{"due", "new", "quiet"}, order)
	found["new_over_30"], found["quiet_over_30"] = a.names(s.access, "over_30=new"), a.names(s.access, "over_30=quiet")
	for _, group := range []string{"due", "new", "quiet", "new_over_30", "quiet_over_30"} {
		require.NotEmpty(t, want[group])
		assert.ElementsMatch(t, want[group], found[group], group)
		assert.InDelta(t, len(want[group]), counts[group], 0, group)
	}
	for _, limit := range []int{1, 7} {
		assert.Equal(t, all, a.toContact(s.access, "", limit), "%d per page", limit)
	}
}

func TestPostgresUndoAndFollowUps(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website := a.newSource(s.access, "Website")
	day := func(detail fields) any { return detail["lead"].(fields)["follow_up_on"] }
	undoLast := func(lead string) fields { return a.undo(s.access, lead, lastEvent(a.lead(s.access, lead))) }

	t.Run("a move before a day that is over", func(t *testing.T) {
		for occurred, after := range map[string]any{"2026-02-26T23:59": "2026-02-27", "2026-02-27T00:00": nil, "2026-02-28T09:00": nil} {
			lead := a.newLead(s.access, website, fields{"created_at": "2026-02-20T09:00"})
			a.exec("UPDATE leads SET follow_up_on = '2026-02-27' WHERE id = $1", lead)
			assert.Equal(t, after, day(a.move(s.access, lead, fields{"stage": "contacted", "occurred_at": occurred})), occurred)
			assert.Equal(t, "2026-02-27", day(undoLast(lead)), occurred)
		}
	})
	t.Run("two moves, each with a day of its own", func(t *testing.T) {
		lead := a.newLead(s.access, website, nil)
		a.followUp(s.access, lead, "2026-03-02")
		a.move(s.access, lead, fields{"stage": "contacted"})
		a.followUp(s.access, lead, "2026-03-09")
		assert.Nil(t, day(a.move(s.access, lead, fields{"stage": "won"})))
		assert.Equal(t, "2026-03-09", day(undoLast(lead)))
		assert.Equal(t, "2026-03-09", day(undoLast(lead)), "picked after the first move, so it stays")
	})
	t.Run("lost straight from new", func(t *testing.T) {
		lead := a.newLead(s.access, website, nil)
		a.followUp(s.access, lead, "2026-03-09")
		a.move(s.access, lead, fields{"stage": "lost", "was_contacted": true, "lost_reason": "other", "lost_reason_text": "pindah kota"})
		back := undoLast(lead)
		assert.Equal(t, "contacted", back["lead"].(fields)["stage"])
		assert.Equal(t, "2026-03-09", day(back))
		assert.Equal(t, "2026-03-09", day(undoLast(lead)))
		again := a.move(s.access, lead, fields{"stage": "lost", "was_contacted": false})
		assert.Equal(t, []any{nil, nil}, column(again["events"], "lost_reason"), "the old reason does not come back")
	})
	t.Run("a day that is over by then", func(t *testing.T) {
		lead := a.newLead(s.access, website, fields{"contact_name": "terlambat"})
		a.followUp(s.access, lead, "2026-03-03")
		won := a.move(s.access, lead, fields{"stage": "won"})
		a.now = a.now.AddDate(0, 0, 3)
		s = a.signedIn(a.login(ownerEmail, testPassword))
		assert.Equal(t, "2026-03-03", day(a.undo(s.access, lead, lastEvent(won))))
		assert.Contains(t, a.toContact(s.access, "", 50), "due terlambat")
	})
}

// One person removes the day while another one takes back the move that had removed it before.
// Whoever is first, the day must not come back.
func TestPostgresADayRemovedDuringAnUndoStaysRemoved(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website := a.newSource(s.access, "Website")
	for _, first := range []string{"remove", "undo"} {
		t.Run(first+" first", func(t *testing.T) {
			lead := a.newLead(s.access, website, nil)
			a.followUp(s.access, lead, "2026-03-02")
			event := lastEvent(a.move(s.access, lead, fields{"stage": "contacted"}))
			calls := []func() *httptest.ResponseRecorder{
				func() *httptest.ResponseRecorder {
					return a.put(leadsPath+"/"+lead+"/follow-up", s.access, fields{"follow_up_on": nil})
				},
				func() *httptest.ResponseRecorder {
					return a.do(http.MethodDelete, leadsPath+"/"+lead+"/events/"+event, nil, withAccess(s.access))
				},
			}
			if first == "undo" {
				slices.Reverse(calls)
			}

			tx, err := a.pool.Begin(t.Context())
			require.NoError(t, err)
			defer func() { _ = tx.Rollback(t.Context()) }()
			_, err = tx.Exec(t.Context(), "SELECT 1 FROM leads WHERE id = $1 FOR UPDATE", lead)
			require.NoError(t, err)
			codes := make(chan int, len(calls))
			for i, call := range calls {
				go func() { codes <- call().Code }()
				// They get the lead in the order they asked for it.
				a.untilWaiting(i + 1)
			}
			require.NoError(t, tx.Commit(t.Context()))
			assert.Equal(t, []int{http.StatusOK, http.StatusOK}, []int{<-codes, <-codes})

			after := a.lead(s.access, lead)["lead"].(fields)
			assert.Equal(t, []any{"new", nil}, []any{after["stage"], after["follow_up_on"]})
		})
	}
}

// A day stays the same day when the clocks of the organization are changed. Only when it
// comes is another moment.
func TestPostgresFollowUpInAnotherTimezone(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	// 3 March, 00:30 in Jakarta, and 2 March, 12:30 in New York.
	a.now = time.Date(2026, 3, 2, 17, 30, 0, 0, time.UTC)
	s := a.register(ownerEmail, "Renovasi Rapi")
	lead := a.newLead(s.access, a.newSource(s.access, "Website"), fields{"contact_name": "Agus"})
	day := func(detail fields) any { return detail["lead"].(fields)["follow_up_on"] }
	a.followUp(s.access, lead, "2026-03-03")
	assert.Equal(t, []string{"due Agus"}, a.toContact(s.access, "", 50))

	a.setOrg(s.access, fields{"timezone": "America/New_York"})
	assert.Equal(t, "2026-03-03", day(a.lead(s.access, lead)))
	assert.Empty(t, a.toContact(s.access, "", 50), "not before tomorrow")
	moved := a.move(s.access, lead, fields{"stage": "contacted"})
	assert.Equal(t, "2026-03-03", day(moved), "still ahead there")
	a.undo(s.access, lead, lastEvent(moved))

	a.setOrg(s.access, fields{"timezone": "Asia/Jakarta"})
	assert.Equal(t, []string{"due Agus"}, a.toContact(s.access, "", 50))
	moved = a.move(s.access, lead, fields{"stage": "contacted"})
	assert.Nil(t, day(moved))
	a.setOrg(s.access, fields{"timezone": "America/New_York"})
	assert.Equal(t, "2026-03-03", day(a.undo(s.access, lead, lastEvent(moved))))
}

func TestPostgresNotesOfExactlyTheLimit(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	lead := a.newLead(s.access, a.newSource(s.access, "Website"), nil)
	// Six characters: a family of three with what joins them, and a line break.
	const family = "👨\u200d👩\u200d👧\n"
	stored := strings.Repeat(family, 166) + "🙂🙂🙂🙂"
	sent := "\r\n " + strings.ReplaceAll(stored, "\n", "\r\n") + " \r\n"
	assert.Equal(t, []any{stored}, column(a.note(s.access, lead, sent)["notes"], "text"))
	assert.Equal(t, 1000, a.count("SELECT char_length(body) FROM lead_notes"))
	rec := a.post(leadsPath+"/"+lead+"/notes", s.access, fields{"text": stored + "🙂"})
	assert.Equal(t, []string{"text too_long"}, a.fieldCodes(rec))
}

func TestPostgresALeadHasAtMost200Notes(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website := a.newSource(s.access, "Website")
	lead, other := a.newLead(s.access, website, nil), a.newLead(s.access, website, nil)
	a.note(s.access, lead, "pertama")
	_, err := a.pool.Exec(t.Context(), `INSERT INTO lead_notes (org_id, id, lead_id, body, created_by, created_at)
		SELECT org_id, gen_random_uuid(), lead_id, body, created_by, created_at FROM lead_notes, generate_series(1, 198)`)
	require.NoError(t, err)
	answers := make(chan int, 2)
	for range 2 {
		go func() { answers <- a.post(leadsPath+"/"+lead+"/notes", s.access, fields{"text": "x"}).Code }()
	}
	assert.ElementsMatch(t, []int{http.StatusCreated, http.StatusUnprocessableEntity}, []int{<-answers, <-answers})
	rec := a.post(leadsPath+"/"+lead+"/notes", s.access, fields{"text": "x"})
	assert.Equal(t, []string{"text too_many_notes"}, a.fieldCodes(rec))
	a.note(s.access, other, "yang lain boleh")
}

// Each one that waits holds a database connection, and other organizations need those too.
func TestPostgresDeletingImportsTakesPlacesOfImports(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.imports.MaxRunning, s.imports.Timeout = 1, 2*time.Second })
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", "created_at,contact_name,source\n2026-02-01 09:00,Agus,Website\n"}
	id := a.must(http.StatusCreated, a.post(importsPath, s.access, file))["id"].(string)
	remove := func() *httptest.ResponseRecorder {
		return a.do(http.MethodDelete, importsPath+"/"+id+"/leads", nil, withAccess(s.access))
	}
	tx, err := a.pool.Begin(t.Context())
	require.NoError(t, err)
	t.Cleanup(func() { _ = tx.Rollback(context.WithoutCancel(t.Context())) })
	_, err = tx.Exec(t.Context(), "SELECT 1 FROM import_jobs FOR UPDATE")
	require.NoError(t, err)

	first := make(chan *httptest.ResponseRecorder, 1)
	go func() { first <- remove() }()
	a.untilWaiting(1)
	second := remove()
	assert.Equal(t, http.StatusServiceUnavailable, second.Code)
	assert.Equal(t, "10", second.Header().Get("Retry-After"))
	assert.Equal(t, http.StatusServiceUnavailable, (<-first).Code, "it does not wait forever")
	assert.Equal(t, 1, a.count("SELECT count(*) FROM leads"))
	require.NoError(t, tx.Rollback(t.Context()))
	assert.Equal(t, fields{"deleted": 1.0}, a.must(http.StatusOK, remove()))
}

func TestPostgresDeleteAnImportWhileItsLeadsAreWorkedOn(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", "created_at,contact_name,source\n2026-02-01 09:00,Agus,Website\n2026-02-01 09:00,Bambang,Website\n"}
	bringIn := func() (id string, leads []string) {
		id = a.must(http.StatusCreated, a.post(importsPath, s.access, file))["id"].(string)
		return id, a.leadIDs(s.access, id)
	}
	hold := func(sql string, args ...any) (letGo func()) {
		tx, err := a.pool.Begin(t.Context())
		require.NoError(t, err)
		t.Cleanup(func() { _ = tx.Rollback(context.WithoutCancel(t.Context())) })
		_, err = tx.Exec(t.Context(), sql, args...)
		require.NoError(t, err)
		return func() { require.NoError(t, tx.Commit(t.Context())) }
	}
	inBackground := func(call func() *httptest.ResponseRecorder) <-chan *httptest.ResponseRecorder {
		answer := make(chan *httptest.ResponseRecorder, 1)
		go func() { answer <- call() }()
		return answer
	}
	nothingLeft := func() {
		for _, table := range []string{"leads", "lead_events", "lead_notes"} {
			assert.Zero(t, a.count("SELECT count(*) FROM "+table), table)
		}
	}

	t.Run("the move was first", func(t *testing.T) {
		id, leads := bringIn()
		letGo := hold("SELECT 1 FROM leads WHERE id = $1 FOR UPDATE", leads[0])
		moved := inBackground(func() *httptest.ResponseRecorder {
			return a.post(leadsPath+"/"+leads[0]+"/events", s.access, fields{"stage": "contacted"})
		})
		a.untilWaiting(1)
		deleted := inBackground(func() *httptest.ResponseRecorder {
			return a.do(http.MethodDelete, importsPath+"/"+id+"/leads", nil, withAccess(s.access))
		})
		a.untilWaiting(2)
		letGo()
		assert.Equal(t, http.StatusCreated, (<-moved).Code)
		assert.Equal(t, fields{"deleted": 2.0}, a.must(http.StatusOK, <-deleted))
		nothingLeft()
		assert.Equal(t, 1, a.count("SELECT (meta->>'worked_on')::int FROM audit_log WHERE action = 'import.leads_deleted'"))
	})
	for name, call := range map[string]func(path string) *httptest.ResponseRecorder{
		"move": func(path string) *httptest.ResponseRecorder {
			return a.post(path+"/events", s.access, fields{"stage": "contacted"})
		},
		"note": func(path string) *httptest.ResponseRecorder {
			return a.post(path+"/notes", s.access, fields{"text": "x"})
		},
		"follow-up": func(path string) *httptest.ResponseRecorder {
			return a.put(path+"/follow-up", s.access, fields{"follow_up_on": "2026-03-09"})
		},
	} {
		t.Run("the deletion was before the "+name, func(t *testing.T) {
			_, leads := bringIn()
			letGo := hold("DELETE FROM leads")
			answer := inBackground(func() *httptest.ResponseRecorder { return call(leadsPath + "/" + leads[0]) })
			a.untilWaiting(1)
			letGo()
			assert.Equal(t, http.StatusNotFound, (<-answer).Code)
			nothingLeft()
		})
	}
}

// The leads of a file that came in twice belong to the second import only.
func TestPostgresImportAgainAfterAllWereDeleted(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	a.newSource(s.access, "Website")
	file := csvFile{"prospek.csv", "external_id,created_at,contact_name,source,lost_at,lost_reason\n" +
		"WEB-1,2026-02-01 09:00,Agus,Website,2026-02-02 09:00,Lainnya: pindah kota\n" +
		",2026-02-01 09:00,Bambang,Website,,\n"}
	left := func(id string) []any {
		job := a.must(http.StatusOK, a.get(importsPath+"/"+id, s.access))
		return []any{job["leads_left"], job["leads_worked_on"]}
	}
	remove := func(id string) any {
		return a.must(http.StatusOK, a.do(http.MethodDelete, importsPath+"/"+id+"/leads", nil, withAccess(s.access)))["deleted"]
	}
	first := a.must(http.StatusCreated, a.post(importsPath, s.access, file))["id"].(string)
	stories := a.texts(leadStories, "Renovasi Rapi")
	for _, lead := range a.leadIDs(s.access, first) {
		a.edit(s.access, lead, fields{"contact_name": "Diubah"})
		a.note(s.access, lead, "x")
	}
	assert.Equal(t, []any{2.0, 2.0}, left(first))
	assert.Equal(t, http.StatusConflict, a.post(importsPath, s.access, file).Code)
	assert.InDelta(t, 2, remove(first), 0)

	second := a.must(http.StatusCreated, a.post(importsPath, s.access, file))
	assert.Equal(t, []any{2.0, 0.0, 0.0}, []any{second["ok_rows"], second["duplicate_rows"], second["error_rows"]})
	assert.Equal(t, stories, a.texts(leadStories, "Renovasi Rapi"), "as the file says")
	assert.InDelta(t, 0, remove(first), 0, "they are not of the first import")
	assert.Equal(t, []any{[]any{0.0, 0.0}, []any{2.0, 0.0}}, []any{left(first), left(second["id"].(string))})
}

func TestPostgresReasonsComeBackFromAnExport(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	from, to := a.register(ownerEmail, "Renovasi Rapi"), a.register("budi@biliar88.id", "Biliar 88")
	website := a.newSource(from.access, "Website")
	a.newSource(to.access, "Website")
	lose := func(name string, reason, text any) {
		lead := a.newLead(from.access, website, fields{"contact_name": name, "created_at": "2026-02-20T09:00"})
		a.move(from.access, lead, fields{"stage": "lost", "was_contacted": false, "lost_reason": reason, "lost_reason_text": text})
	}
	for i, reason := range []string{"price", "no_reply", "elsewhere", "not_served", "only_asking", "other"} {
		lose(fmt.Sprint("alasan ", i), reason, nil)
	}
	for i, text := range []string{"Harga: 5 juta, \"mahal\"; ya", "=1+1", ": titik dua", "Lainnya: lagi", "dua  spasi", strings.Repeat("🙂", 100)} {
		lose(fmt.Sprint("teks ", i), "other", text)
	}
	lose("tanpa alasan", nil, nil)
	open := a.newLead(from.access, website, fields{"contact_name": "janji", "created_at": "2026-02-20T09:00"})
	a.followUp(from.access, open, "2026-03-09")

	file := csvFile{"prospek.csv", a.get(exportPath, from.access).Body.String()}
	assert.Contains(t, file.content, "2026-03-09")
	preview := a.must(http.StatusOK, a.post(dryRun, to.access, file))
	assert.Equal(t, []any{[]any{}, []any{"follow_up_on"}}, []any{preview["errors"], preview["notices"].(fields)["ignored_columns"]})
	a.must(http.StatusCreated, a.post(importsPath, to.access, file))
	assert.Equal(t, a.texts(leadStories, "Renovasi Rapi"), a.texts(leadStories, "Biliar 88"))
	assert.Equal(t, 0, a.count("SELECT count(*) FROM leads l JOIN organizations o ON o.id = l.org_id WHERE o.slug = 'biliar-88' AND l.follow_up_on IS NOT NULL"))
}
