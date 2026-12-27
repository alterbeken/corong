//go:build integration

package handler

import (
	"encoding/base64"
	"fmt"
	"net/http"
	"net/url"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// driftedLeads works out every lead's columns from its events alone and returns
// the leads where the two disagree. It does not share code with the service.
const driftedLeads = `
	WITH derived AS (
		SELECT org_id, lead_id,
			(array_agg(stage_to ORDER BY occurred_at DESC, id DESC))[1] AS stage,
			min(occurred_at) FILTER (WHERE stage_to = 'new') AS created_at,
			min(occurred_at) FILTER (WHERE stage_to NOT IN ('new', 'lost')) AS first_contacted_at,
			max(occurred_at) FILTER (WHERE stage_to IN ('won', 'lost')) AS closed_at
		FROM lead_events GROUP BY org_id, lead_id
	)
	SELECT count(*) FROM leads l FULL JOIN derived d ON d.org_id = l.org_id AND d.lead_id = l.id
	WHERE (l.current_stage, l.created_at, l.first_contacted_at, l.closed_at)
		IS DISTINCT FROM (d.stage, d.created_at, d.first_contacted_at, d.closed_at)`

func TestPostgresLeadColumnsFollowEvents(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	move := func(lead, stage string) int {
		// With what winning a lead and losing a new one need.
		return a.post(leadsPath+"/"+lead+"/events", s.access, map[string]any{"stage": stage, "was_contacted": false, "value_idr": nil}).Code
	}

	paths := [][]string{{}, {"contacted"}, {"lost"}, {"won"}, {"contacted", "qualified", "proposal", "won"}, {"qualified", "lost"}}
	for _, stages := range paths {
		lead := a.newLead(s.access, source, nil)
		for _, stage := range stages {
			// Nine moves in all, within the life of one access token.
			a.now = a.now.Add(time.Minute)
			require.Equal(t, http.StatusCreated, move(lead, stage))
		}
	}
	key := a.newKey(s.access, false)
	a.must(http.StatusOK, a.ingest(key.key, "satu", ingestBody("WEB-1", "WEB-2")))
	a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", "" +
		"created_at,contact_name,source,contacted_at,qualified_at,proposal_at,won_at,lost_at\n" +
		"2026-01-05,Wahyu,Website,,,,,\n" +
		"2026-01-05,Rizal,Website,2026-01-06,,2026-01-08,2026-01-08,\n" +
		"2026-01-05,Sukma,Website,2026-01-05,2026-01-05,,,2026-01-05\n" +
		"2026-01-05,Darma,Website,,,,,2026-01-09\n"}))
	require.Equal(t, len(paths)+2+4, a.count("SELECT count(*) FROM leads"))
	assert.Zero(t, a.count(driftedLeads))

	t.Run("two people move the same lead at once", func(t *testing.T) {
		lead := a.newLead(s.access, source, nil)
		var wg sync.WaitGroup
		codes := make(chan int, 40)
		for i := range 40 {
			stage := []string{"contacted", "qualified", "proposal", "won", "lost"}[i%5]
			wg.Go(func() { codes <- move(lead, stage) })
		}
		wg.Wait()
		close(codes)
		moved := 0
		for code := range codes {
			assert.Contains(t, []int{http.StatusCreated, http.StatusConflict}, code)
			if code == http.StatusCreated {
				moved++
			}
		}
		assert.Equal(t, moved+1, a.count("SELECT count(*) FROM lead_events WHERE lead_id = $1", lead), "one event per accepted move")
		assert.Equal(t, 1, a.count("SELECT count(*) FROM lead_events WHERE lead_id = $1 AND stage_to IN ('won', 'lost')", lead))
		assert.Zero(t, a.count(driftedLeads))
	})

	t.Run("a failed update takes the event with it", func(t *testing.T) {
		lead := a.newLead(s.access, source, nil)
		_, err := a.pool.Exec(t.Context(), `
			CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'refused'; END $$;
			CREATE TRIGGER refuse BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION refuse()`)
		require.NoError(t, err)
		assert.Equal(t, http.StatusInternalServerError, move(lead, "contacted"))
		assert.Equal(t, 1, a.count("SELECT count(*) FROM lead_events WHERE lead_id = $1", lead))
		_, err = a.pool.Exec(t.Context(), "DROP TRIGGER refuse ON leads")
		require.NoError(t, err)
		assert.Zero(t, a.count(driftedLeads))
	})

	t.Run("the check itself notices drift", func(t *testing.T) {
		_, err := a.pool.Exec(t.Context(), "UPDATE leads SET first_contacted_at = first_contacted_at + interval '1 second' WHERE current_stage = 'contacted'")
		require.NoError(t, err)
		assert.Positive(t, a.count(driftedLeads))
	})
}

func TestPostgresMoveLead(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	lead := a.newLead(s.access, a.newSource(s.access, "Website"), nil)
	events := leadsPath + "/" + lead + "/events"

	a.now = a.now.Add(3 * time.Minute)
	a.must(http.StatusCreated, a.post(events, s.access, map[string]any{"stage": "proposal", "value_idr": 8_450_000}))
	a.now = a.now.Add(7 * time.Minute)
	detail := a.must(http.StatusCreated, a.post(events, s.access, map[string]any{"stage": "won", "value_idr": 7_900_000}))

	got := detail["lead"].(map[string]any)
	assert.Equal(t, "won", got["stage"])
	assert.Equal(t, "2026-03-02T09:03:00Z", got["first_contacted_at"])
	assert.Equal(t, "2026-03-02T09:10:00Z", got["closed_at"])
	assert.EqualValues(t, 7_900_000, got["value_idr"])

	var timeline []string
	for _, e := range detail["events"].([]any) {
		event := e.(map[string]any)
		timeline = append(timeline, fmt.Sprint(event["stage_from"], " ", event["stage_to"], " ", event["actor_name"], " ", event["value_idr"]))
	}
	assert.Equal(t, []string{
		"<nil> new Sari Wulandari <nil>", "new proposal Sari Wulandari 8.45e+06", "proposal won Sari Wulandari 7.9e+06",
	}, timeline)

	assert.Equal(t, http.StatusConflict, a.post(events, s.access, map[string]any{"stage": "lost"}).Code)
	assert.Equal(t, []string{"stage unknown_stage"}, a.fieldCodes(a.post(events, s.access, map[string]any{"stage": "menang"})))
	assert.Equal(t, []string{"value_idr out_of_range"}, a.fieldCodes(a.post(events, s.access, map[string]any{"stage": "won", "value_idr": -1})))
}

// The second server's clock is behind the first one's.
func TestPostgresMoveLeadWithEarlierClock(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	events := leadsPath + "/" + a.newLead(s.access, a.newSource(s.access, "Website"), nil) + "/events"

	a.now = a.now.Add(3 * time.Minute)
	a.must(http.StatusCreated, a.post(events, s.access, map[string]any{"stage": "contacted"}))
	a.now = a.now.Add(3 * time.Minute)
	a.must(http.StatusCreated, a.post(events, s.access, map[string]any{"stage": "qualified"}))
	a.now = a.now.Add(-2 * time.Second)
	detail := a.must(http.StatusCreated, a.post(events, s.access, map[string]any{"stage": "proposal"}))

	timeline := detail["events"].([]any)
	last := timeline[len(timeline)-1].(map[string]any)
	assert.Equal(t, "proposal", last["stage_to"])
	assert.Equal(t, "2026-03-02T09:06:00Z", last["occurred_at"])
}

func TestPostgresCreateLeadRefusals(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	a.newLead(s.access, source, map[string]any{"external_id": "WEB-1"})

	for _, tt := range []struct {
		name   string
		fields map[string]any
		want   string
	}{
		{"no name", map[string]any{"contact_name": " "}, "contact_name required"},
		{"bad phone", map[string]any{"contact_phone": "0812"}, "contact_phone invalid_phone"},
		{"negative value", map[string]any{"value_idr": -1}, "value_idr out_of_range"},
		{"external ID in use", map[string]any{"external_id": "WEB-1"}, "external_id taken"},
		{"unknown source", map[string]any{"source_id": uuid.NewString()}, "source_id unknown_source"},
		{"unknown partner", map[string]any{"partner_id": uuid.NewString()}, "partner_id unknown_partner"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			body := map[string]any{"contact_name": "Wahyu Prasetyo", "source_id": source}
			for k, v := range tt.fields {
				body[k] = v
			}
			assert.Equal(t, []string{tt.want}, a.fieldCodes(a.post(leadsPath, s.access, body)))
		})
	}
	assert.Equal(t, 1, a.count("SELECT count(*) FROM leads"))
}

func TestPostgresPhoneNumbers(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	const owner = "budi@biliar88.id"
	s := a.register(owner, "Biliar 88")
	source := a.newSource(s.access, "Website")
	viewer := a.addMember(owner, "maria@hitungbuku.id", "viewer")
	phoneOf := func(lead, access string) (any, any) {
		detail := a.must(http.StatusOK, a.get(leadsPath+"/"+lead, access))
		return detail["lead"].(map[string]any)["contact_phone"], detail["same_phone_leads"]
	}

	first := a.newLead(s.access, source, map[string]any{"contact_phone": "0812-3456-7890"})
	phone, same := phoneOf(first, s.access)
	assert.Nil(t, phone, "not kept unless the organization asks for it")
	assert.EqualValues(t, 0, same)
	hasPhone := func(lead, access string) any {
		return a.must(http.StatusOK, a.get(leadsPath+"/"+lead, access))["has_phone"]
	}
	assert.Equal(t, true, hasPhone(first, s.access), "there is one, although it was not kept")
	assert.Equal(t, true, hasPhone(first, viewer.access))
	assert.Equal(t, false, hasPhone(a.newLead(s.access, source, nil), s.access))

	a.must(http.StatusOK, a.do(http.MethodPatch, orgPath, map[string]any{"store_contact_phones": true}, withAccess(s.access)))
	second := a.newLead(s.access, source, map[string]any{"contact_phone": "+62 812 3456 7890"})
	phone, same = phoneOf(second, s.access)
	assert.Equal(t, "6281234567890", phone)
	assert.EqualValues(t, 1, same, "recognized although the first number was not kept")
	phone, _ = phoneOf(second, viewer.access)
	assert.Equal(t, "+62 8•• ••• 7890", phone)

	search := func(access, text string) []any {
		return a.must(http.StatusOK, a.get(leadsPath+"?q="+url.QueryEscape(text), access))["items"].([]any)
	}
	found := search(s.access, "0812 3456 7890")
	require.Len(t, found, 2, "a whole number finds both")
	assert.Equal(t, "6281234567890", found[0].(map[string]any)["contact_phone"])
	assert.Empty(t, search(viewer.access, "0812 3456 7890"), "a viewer cannot find out a masked number by trying")

	name := found[0].(map[string]any)["contact_name"].(string)
	byName := search(viewer.access, name)
	require.NotEmpty(t, byName)
	assert.Equal(t, "+62 8•• ••• 7890", byName[0].(map[string]any)["contact_phone"])
	assert.NotContains(t, a.logs.String(), "3456")
	assert.NotContains(t, a.logs.String(), "Wahyu")
}

func TestPostgresListLeads(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	website, ads := a.newSource(s.access, "Website"), a.newSource(s.access, "Iklan")
	partner := a.newPartner(s.access, "Darma")

	// 17.00 UTC is midnight in Jakarta. The two leads around it are a second
	// apart and on different days. C and D came in at the same moment.
	at := func(text string) time.Time {
		parsed, err := time.Parse(time.RFC3339, text)
		require.NoError(t, err)
		return parsed
	}
	ids := map[string]string{}
	for _, l := range []struct {
		name, time, source string
		fields             map[string]any
	}{
		{"Agus 100%", "2026-02-01T16:59:59Z", website, nil},
		{"Bambang", "2026-02-01T17:00:00Z", website, map[string]any{"partner_id": partner}},
		{"Citra", "2026-02-02T03:00:00Z", ads, map[string]any{"external_id": "WEB-77"}},
		{"Dewi", "2026-02-02T03:00:00Z", ads, nil},
		{"Eko", "2026-02-02T16:59:59Z", website, nil},
		{"Fitri", "2026-02-02T17:00:00Z", website, nil},
	} {
		a.now = at(l.time)
		fields := map[string]any{"contact_name": l.name}
		for k, v := range l.fields {
			fields[k] = v
		}
		// The access token would have expired in between.
		access := a.signedIn(a.login("sari@renovasirapi.id", testPassword)).access
		ids[l.name] = a.newLead(access, l.source, fields)
	}
	access := a.signedIn(a.login("sari@renovasirapi.id", testPassword)).access
	a.must(http.StatusCreated, a.post(leadsPath+"/"+ids["Eko"]+"/events", access, map[string]any{"stage": "won", "value_idr": nil}))

	list := func(query string) ([]string, any) {
		body := a.must(http.StatusOK, a.get(leadsPath+"?"+query, access))
		names := []string{}
		for _, item := range body["items"].([]any) {
			names = append(names, item.(map[string]any)["contact_name"].(string))
		}
		return names, body["next_cursor"]
	}

	for _, tt := range []struct {
		query string
		want  []string
	}{
		{"", []string{"Fitri", "Eko", "Dewi", "Citra", "Bambang", "Agus 100%"}},
		{"sort=created_at", []string{"Agus 100%", "Bambang", "Citra", "Dewi", "Eko", "Fitri"}},
		{"from=2026-02-02&to=2026-02-02", []string{"Eko", "Dewi", "Citra", "Bambang"}},
		{"from=2026-02-03", []string{"Fitri"}},
		{"to=2026-02-01", []string{"Agus 100%"}},
		{"stage=won", []string{"Eko"}},
		{"stage=new&source_id=" + website, []string{"Fitri", "Bambang", "Agus 100%"}},
		{"partner_id=" + partner, []string{"Bambang"}},
		{"q=BAMB", []string{"Bambang"}},
		{"q=web-77", []string{"Citra"}},
		{"q=" + url.QueryEscape("00%"), []string{"Agus 100%"}},
		{"q=" + url.QueryEscape("%%%"), []string{}},
		{"q=___", []string{}},
	} {
		t.Run(tt.query, func(t *testing.T) {
			names, next := list(tt.query)
			assert.Equal(t, tt.want, names)
			assert.Nil(t, next)
		})
	}

	for _, sort := range []string{"-created_at", "created_at"} {
		for limit := 1; limit <= 6; limit++ {
			t.Run(fmt.Sprintf("pages of %d by %s", limit, sort), func(t *testing.T) {
				want, _ := list("sort=" + sort)
				var got []string
				query := fmt.Sprintf("sort=%s&limit=%d", sort, limit)
				names, next := list(query)
				got = append(got, names...)
				for next != nil {
					names, next = list(query + "&cursor=" + next.(string))
					require.NotEmpty(t, names, "a next page is never empty")
					got = append(got, names...)
				}
				assert.Equal(t, want, got)
			})
		}
	}

	huge := base64.RawURLEncoding.EncodeToString([]byte("9223372036854775807." + uuid.NewString()))
	for query, want := range map[string]string{
		"stage=menang":                  "stage unknown_stage",
		"sort=value":                    "sort unknown_sort",
		"sort=-waiting":                 "sort unknown_sort",
		"from=2026-02-02&to=2026-02-01": "to before_from",
		"q=ab":                          "q too_short",
		"q=%ff%ff%ff":                   "q invalid",
		"limit=0":                       "limit out_of_range",
		"limit=101":                     "limit out_of_range",
		"cursor=abc":                    "cursor invalid",
		"cursor=" + huge:                "cursor invalid",
	} {
		t.Run("refuses "+query, func(t *testing.T) {
			assert.Equal(t, []string{want}, a.fieldCodes(a.get(leadsPath+"?"+query, access)))
		})
	}
	assert.Equal(t, http.StatusBadRequest, a.get(leadsPath+"?from=kemarin", access).Code)
	assert.Equal(t, http.StatusBadRequest, a.get(leadsPath+"?source_id=1", access).Code)
	assert.Equal(t, http.StatusBadRequest, a.get(leadsPath+"?import_id=1", access).Code)
}

// stage_since comes from the columns of the lead for some stages and from its events for
// the others, and has to be the time of the event that brought it there.
func TestPostgresLeadsByTimeInStage(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	a.now = time.Date(2026, 3, 20, 5, 0, 0, 0, time.UTC)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website := a.newSource(s.access, "Website")
	a.newSource(s.access, "Iklan")
	// The number says how many leads have been where they are for longer. Two came to their
	// stage at the same moment. The last three are over, and nobody waits for them.
	job := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", "" +
		"created_at,contact_name,source,contacted_at,qualified_at,proposal_at,won_at,lost_at\n" +
		"2026-03-10T00:00:00Z,6 baru,Website,,,,,\n" +
		"2026-03-02T00:00:00Z,1 baru,Iklan,,,,,\n" +
		"2026-03-01T00:00:00Z,3 dihubungi,Website,2026-03-05T00:00:00Z,,,,\n" +
		"2026-03-04T00:00:00Z,2 memenuhi,Website,2026-03-04T01:00:00Z,2026-03-04T02:00:00Z,,,\n" +
		"2026-02-01T00:00:00Z,7 penawaran,Website,2026-02-02T00:00:00Z,2026-02-03T00:00:00Z,2026-03-11T00:00:00Z,,\n" +
		"2026-02-01T00:00:00Z,0 penawaran,Iklan,,,2026-02-02T00:00:00Z,,\n" +
		"2026-01-01T00:00:00Z,A menang,Website,,,,2026-01-02T00:00:00Z,\n" +
		"2026-01-01T00:00:00Z,C hilang,Website,,,,,2026-01-04T00:00:00Z\n" +
		"2026-01-01T00:00:00Z,B hilang,Website,2026-01-02T00:00:00Z,,,,2026-01-03T00:00:00Z\n"}))
	require.EqualValues(t, 9, job["ok_rows"])
	at := fields{"created_at": "2026-03-06T00:00:00Z"}
	a.edit(s.access, a.newLead(s.access, website, at), fields{"contact_name": "4 bersamaan"})
	a.edit(s.access, a.newLead(s.access, website, at), fields{"contact_name": "5 bersamaan"})

	since := func(names ...string) []string { return names }
	list := func(query string) (names []string, next any) {
		body := a.must(http.StatusOK, a.get(leadsPath+"?"+query, s.access))
		names = []string{}
		for _, item := range body["items"].([]any) {
			names = append(names, item.(fields)["contact_name"].(string))
		}
		return names, body["next_cursor"]
	}
	for query, want := range map[string][]string{
		"": since("0 penawaran", "1 baru", "2 memenuhi", "3 dihubungi", "4 bersamaan", "5 bersamaan", "6 baru", "7 penawaran",
			"A menang", "B hilang", "C hilang"),
		"&stage=new":                        since("1 baru", "4 bersamaan", "5 bersamaan", "6 baru"),
		"&stage=proposal":                   since("0 penawaran", "7 penawaran"),
		"&stage=lost":                       since("B hilang", "C hilang"),
		"&source_id=" + website + "&q=baru": since("6 baru"),
		"&from=2026-03-04&to=2026-03-06":    since("2 memenuhi", "4 bersamaan", "5 bersamaan"),
		"&import_id=" + job["id"].(string):  since("0 penawaran", "1 baru", "2 memenuhi", "3 dihubungi", "6 baru", "7 penawaran", "A menang", "B hilang", "C hilang"),
	} {
		for limit := 1; limit <= 11; limit++ {
			var got []string
			names, next := list(fmt.Sprintf("sort=waiting&limit=%d%s", limit, query))
			got = append(got, names...)
			for next != nil {
				names, next = list(fmt.Sprintf("sort=waiting&limit=%d%s&cursor=%s", limit, query, next))
				require.NotEmpty(t, names, "a next page is never empty")
				got = append(got, names...)
			}
			assert.Equal(t, want, got, "pages of %d with %q", limit, query)
		}
	}

	t.Run("it is the time of the last event", func(t *testing.T) {
		for _, sort := range []string{"waiting", "created_at", "-created_at"} {
			items := a.must(http.StatusOK, a.get(leadsPath+"?sort="+sort, s.access))["items"].([]any)
			require.Len(t, items, 11)
			for _, item := range items {
				lead := item.(fields)
				detail := a.lead(s.access, lead["id"].(string))
				events := detail["events"].([]any)
				last := events[len(events)-1].(fields)
				assert.Equal(t, last["occurred_at"], lead["stage_since"], "%s by %s", lead["contact_name"], sort)
				assert.Equal(t, last["occurred_at"], detail["lead"].(fields)["stage_since"], "%s in its detail", lead["contact_name"])
			}
		}
	})
	t.Run("a move between two pages loses nobody else", func(t *testing.T) {
		names, next := list("sort=waiting&stage=new&limit=2")
		assert.Equal(t, since("1 baru", "4 bersamaan"), names)
		for _, item := range a.must(http.StatusOK, a.get(leadsPath+"?q=1+baru", s.access))["items"].([]any) {
			moved := a.move(s.access, item.(fields)["id"].(string), fields{"stage": "contacted"})
			assert.Equal(t, "2026-03-20T05:00:00Z", moved["lead"].(fields)["stage_since"])
			names, _ = list("sort=waiting&stage=new&limit=2&cursor=" + next.(string))
			assert.Equal(t, since("5 bersamaan", "6 baru"), names)
			undone := a.undo(s.access, item.(fields)["id"].(string), lastEvent(moved))
			assert.Equal(t, "2026-03-02T00:00:00Z", undone["lead"].(fields)["stage_since"], "back to when it came in")
		}
	})
}

func TestPostgresLeadsOfAnImport(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	viewer := a.addMember(ownerEmail, "budi@renovasirapi.id", "viewer")
	source := a.newSource(s.access, "Website")
	load := func(file string) (string, float64) {
		job := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", "external_id,created_at,contact_name,source\n" + file}))
		return job["id"].(string), job["ok_rows"].(float64)
	}
	names := func(access, query string) []string {
		names := []string{}
		for _, item := range a.must(http.StatusOK, a.get(leadsPath+"?"+query, access))["items"].([]any) {
			names = append(names, item.(fields)["contact_name"].(string))
		}
		return names
	}

	first, _ := load("K-1,2026-01-05,Agus,Website\nK-2,2026-02-05,Bambang,Website\n")
	// K-2 is there already, so this import did not add it.
	second, added := load("K-2,2026-02-05,Bambang,Website\nK-3,2025-12-05,Citra,Website\n")
	assert.EqualValues(t, 1, added)
	key := a.newKey(s.access, false)
	a.must(http.StatusOK, a.ingest(key.key, "satu", ingestBody("WEB-1")))
	byHand := a.newLead(s.access, source, nil)

	assert.Equal(t, []string{"Bambang", "Agus"}, names(s.access, "import_id="+first))
	assert.Equal(t, []string{"Agus", "Bambang"}, names(s.access, "sort=created_at&import_id="+first))
	assert.Equal(t, []string{"Citra"}, names(s.access, "import_id="+second))
	assert.Equal(t, []string{"Agus"}, names(s.access, "to=2026-01-31&import_id="+first))
	assert.Equal(t, []string{"Bambang", "Agus"}, names(viewer.access, "import_id="+first), "a viewer sees who came in with a file")

	t.Run("a lead that moved on is still from the import", func(t *testing.T) {
		agus := a.must(http.StatusOK, a.get(leadsPath+"?q=agus", s.access))["items"].([]any)[0].(fields)["id"].(string)
		a.move(s.access, agus, fields{"stage": "contacted"})
		assert.Equal(t, []string{"Bambang", "Agus"}, names(s.access, "import_id="+first))
	})
	t.Run("other IDs that are no import", func(t *testing.T) {
		assert.Empty(t, names(s.access, "import_id="+key.id), "an API key brought leads too")
		assert.Empty(t, names(s.access, "import_id="+a.userID(ownerEmail)), "and so did a person")
		assert.Empty(t, names(s.access, "import_id="+byHand))
	})
}

func TestPostgresDeleteLead(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	lead := a.newLead(s.access, source, map[string]any{"contact_name": "Wahyu Prasetyo"})
	kept := a.newLead(s.access, source, nil)

	remove := func() int { return a.do(http.MethodDelete, leadsPath+"/"+lead, nil, withAccess(s.access)).Code }
	require.Equal(t, http.StatusNoContent, remove())
	assert.Equal(t, http.StatusNotFound, remove())
	assert.Equal(t, http.StatusNotFound, a.get(leadsPath+"/"+lead, s.access).Code)
	assert.Equal(t, http.StatusOK, a.get(leadsPath+"/"+kept, s.access).Code)

	assert.Zero(t, a.count("SELECT count(*) FROM lead_events WHERE lead_id = $1", lead))
	assert.Equal(t, 1, a.count("SELECT count(*) FROM audit_log WHERE action = 'lead.deleted' AND entity_id = $1", lead))
	assert.Zero(t, a.count("SELECT count(*) FROM audit_log WHERE audit_log::text ILIKE '%wahyu%'"))
}

func TestPostgresPageOfAnotherSession(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	var session string
	require.NoError(t, a.pool.QueryRow(t.Context(), "SELECT id::text FROM sessions").Scan(&session))
	create := func(name, page string) int {
		return a.do(http.MethodPost, partnersPath, map[string]any{"name": name}, withAccess(s.access),
			func(r *http.Request) { r.Header.Set("X-Corong-Session", page) }).Code
	}

	assert.Equal(t, http.StatusConflict, create("Darma", uuid.NewString()))
	assert.Zero(t, a.count("SELECT count(*) FROM partners"))
	assert.Equal(t, http.StatusCreated, create("Darma", session))
}
