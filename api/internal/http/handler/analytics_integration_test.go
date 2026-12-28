//go:build integration

package handler

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const analyticsPath = "/api/v1/analytics/"

// Every report with the parameters it cannot do without, except the period.
var reports = []string{
	"overview?",
	"funnel?",
	"timeseries?granularity=week&metric=leads&",
	"breakdown?by=source&",
	"response-time?",
	"heatmap?",
	"cohorts?",
}

// Twelve leads in Jakarta time. The period of most tests is 9 to 22 March 2026,
// Monday to Sunday, and the 14 days before it are 23 February to 8 March.
//
//	     came in           source    partner  first contact  outcome
//	L1   Mon 9/3  00:30    WhatsApp  Dago     10 min         won after 3 days, 1,000,000
//	L2   Mon 9/3  09:00    WhatsApp  Cimahi   30 min         lost after proposal
//	L3   Tue 10/3 09:15    Iklan     Dago     2 h            won after 10 days, 2,000,000
//	L4   Wed 11/3 19:00    Iklan     Cimahi   4 h            still contacted
//	L5   Sun 15/3 23:30    WhatsApp  -        never          lost
//	L6   Mon 16/3 09:45    WhatsApp  Dago     20 min         won after 1 day, value unknown
//	L7   Tue 17/3 09:00    Iklan     -        never          still new
//	L8   Sun 22/3 23:59    WhatsApp  Cimahi   30 h           still qualified
//	P1   Mon 23/2 00:00    WhatsApp  Dago     60 min         won after 20 days, 500,000
//	P2   Sun 8/3  23:59:59 WhatsApp  Cimahi   5 min          lost after contacted
//	P3   Wed 4/3  10:00    Iklan     -        never          still new
//	P4   Thu 5/3  10:00    Iklan     Dago     3 h            still qualified
//
// X1 comes a second before the previous period and X2 right after the current
// one. L1 came in on 8 March in UTC, so it is in the wrong period, day and hour
// for a query that forgets the timezone.
const reportLeads = `external_id,created_at,contact_name,source,partner,value_idr,contacted_at,qualified_at,proposal_at,won_at,lost_at
L1,2026-03-09 00:30,L1,WhatsApp,Dago,1000000,2026-03-09 00:40,2026-03-10 00:30,,2026-03-12 00:30,
L2,2026-03-09 09:00,L2,WhatsApp,Cimahi,700000,2026-03-09 09:30,,2026-03-10 09:00,,2026-03-11 09:00
L3,2026-03-10 09:15,L3,Iklan,Dago,2000000,2026-03-10 11:15,,,2026-03-20 09:15,
L4,2026-03-11 19:00,L4,Iklan,Cimahi,,2026-03-11 23:00,,,,
L5,2026-03-15 23:30,L5,WhatsApp,,,,,,,2026-03-16 23:30
L6,2026-03-16 09:45,L6,WhatsApp,Dago,,2026-03-16 10:05,,,2026-03-17 09:45,
L7,2026-03-17 09:00,L7,Iklan,,,,,,,
L8,2026-03-22 23:59,L8,WhatsApp,Cimahi,,2026-03-24 05:59,2026-03-24 23:59,,,
P1,2026-02-23 00:00,P1,WhatsApp,Dago,500000,2026-02-23 01:00,,,2026-03-15 00:00,
P2,2026-03-08 23:59:59,P2,WhatsApp,Cimahi,,2026-03-09 00:04:59,,,,2026-03-09 23:59:59
P3,2026-03-04 10:00,P3,Iklan,,,,,,,
P4,2026-03-05 10:00,P4,Iklan,Dago,,2026-03-05 13:00,2026-03-06 10:00,,,
X1,2026-02-22 23:59:59,X1,WhatsApp,Dago,,,,,,
X2,2026-03-23 00:00,X2,WhatsApp,Dago,,,,,,
`

type reportAPI struct {
	*testAPI
	access  string
	sources map[string]string
	partner map[string]string
}

func newReportAPI(t *testing.T) reportAPI {
	t.Helper()
	a := newTestAPI(t)
	// Noon in Jakarta on 5 April.
	a.now = time.Date(2026, 4, 5, 5, 0, 0, 0, time.UTC)
	add := func(email, organization string) reportAPI {
		s := a.register(email, organization)
		r := reportAPI{testAPI: a, access: s.access, sources: map[string]string{}, partner: map[string]string{}}
		for _, name := range []string{"WhatsApp", "Iklan"} {
			r.sources[name] = a.newSource(s.access, name)
		}
		for _, name := range []string{"Dago", "Cimahi"} {
			r.partner[name] = a.newPartner(s.access, name)
		}
		job := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", reportLeads}))
		require.EqualValues(t, 14, job["ok_rows"])
		return r
	}
	// The same leads again, so a query without org_id counts everything twice.
	add("budi@biliar88.id", "Biliar 88")
	return add("sari@renovasirapi.id", "Renovasi Rapi")
}

const (
	march      = "from=2026-03-09&to=2026-03-22"
	comparison = march + "&compare=previous"
)

type fields = map[string]any

func (a reportAPI) report(path string) fields {
	a.t.Helper()
	return a.must(http.StatusOK, a.get(analyticsPath+path, a.access))
}

func TestPostgresReportPeriods(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	_, err := a.pool.Exec(t.Context(), "UPDATE memberships SET role = 'viewer' WHERE user_id = (SELECT id FROM users WHERE email = 'sari@renovasirapi.id')")
	require.NoError(t, err)

	for _, path := range reports {
		t.Run(strings.TrimRight(path, "?&"), func(t *testing.T) {
			both := a.must(http.StatusOK, a.get(analyticsPath+path+comparison, a.access))
			assert.Equal(t, "Asia/Jakarta", both["timezone"])
			assert.Equal(t, "2026-02-22T16:59:59Z", both["first_lead_at"], "X1, although it is in neither period")
			current, previous := both["current"].(fields), both["previous"].(fields)
			assert.Equal(t, []any{"2026-03-09", "2026-03-22"}, []any{current["from"], current["to"]})
			assert.Equal(t, []any{"2026-02-23", "2026-03-08"}, []any{previous["from"], previous["to"]})

			alone := a.report(path + march)
			assert.NotContains(t, alone, "previous")
			assert.Equal(t, both["first_lead_at"], alone["first_lead_at"])
			assert.Equal(t, both["first_lead_at"], a.report(path + march + "&source_id=" + a.sources["Iklan"])["first_lead_at"],
				"of the organization, also when the first lead of the source came later")
			assert.Equal(t, current, alone["current"], "comparing changes nothing about the period itself")
			assert.Equal(t, previous, a.report(path + "from=2026-02-23&to=2026-03-08")["current"],
				"the previous period is what it would be on its own")

			for query, want := range map[string]string{
				"from=2026-03-22&to=2026-03-09": "to before_from",
				"from=2024-01-01&to=2026-01-01": "to too_long",
				"from=1999-12-31&to=2000-01-01": "from too_old",
				march + "&compare=next":         "compare unknown_compare",
			} {
				assert.Equal(t, []string{want}, a.fieldCodes(a.get(analyticsPath+path+query, a.access)), query)
			}
			assert.Equal(t, http.StatusOK, a.get(analyticsPath+path+"from=2024-01-01&to=2025-12-31", a.access).Code, "731 days")
			assert.Equal(t, http.StatusBadRequest, a.get(analyticsPath+path+"from=2026-03-09", a.access).Code)
		})
	}
}

func TestPostgresReportsWithoutALead(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	// Not even the leads of the others count.
	access := a.register("wati@tokowati.id", "Toko Wati").access
	for _, path := range reports {
		report := a.must(http.StatusOK, a.get(analyticsPath+path+comparison, access))
		assert.Contains(t, report, "first_lead_at", path)
		assert.Nil(t, report["first_lead_at"], path)
	}
}

func TestPostgresOverview(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)

	report := a.report("overview?" + comparison)
	// Contacted: all but L5 and L7. Qualified or further: L1, L2 (proposal), L3
	// (won), L6 (won), L8. Won: L1, L3, L6. Lost: L2, L5.
	// Revenue: 1,000,000 + 2,000,000, L6 has no value and L2 was lost.
	// Minutes to contact: 10, 20, 30, 120, 240, 1800. The median is in the middle
	// of 30 and 120: 75 minutes, 4500 seconds.
	assert.Equal(t, fields{
		"from": "2026-03-09", "to": "2026-03-22",
		"leads": 8.0, "contacted": 6.0, "qualified": 5.0, "won": 3.0, "lost": 2.0,
		"contacted_rate": 6.0 / 8, "qualified_rate": 5.0 / 8, "win_rate": 3.0 / 8, "closed_win_rate": 3.0 / (3 + 2),
		"revenue_idr": 3_000_000.0, "won_without_value": 1.0, "median_seconds_to_contact": 4500.0,
		// L1, L3, L6 and P1, which came in before.
		"won_in_period": fields{"leads": 4.0, "revenue_idr": 3_500_000.0, "without_value": 1.0},
	}, report["current"])
	// Contacted: P1, P2, P4. Qualified: P1, P4. Won: P1. Lost: P2.
	// Minutes to contact: 5, 60, 180.
	assert.Equal(t, fields{
		"from": "2026-02-23", "to": "2026-03-08",
		"leads": 4.0, "contacted": 3.0, "qualified": 2.0, "won": 1.0, "lost": 1.0,
		"contacted_rate": 3.0 / 4, "qualified_rate": 2.0 / 4, "win_rate": 1.0 / 4, "closed_win_rate": 1.0 / (1 + 1),
		"revenue_idr": 500_000.0, "won_without_value": 0.0, "median_seconds_to_contact": 3600.0,
		// P1 was won later.
		"won_in_period": fields{"leads": 0.0, "revenue_idr": 0.0, "without_value": 0.0},
	}, report["previous"])

	t.Run("filters", func(t *testing.T) {
		leads := func(filter string) []any {
			both := a.report("overview?" + comparison + filter)
			return []any{both["current"].(fields)["leads"], both["previous"].(fields)["leads"]}
		}
		assert.Equal(t, []any{5.0, 2.0}, leads("&source_id="+a.sources["WhatsApp"]), "L1 L2 L5 L6 L8, P1 P2")
		assert.Equal(t, []any{3.0, 1.0}, leads("&partner_id="+a.partner["Cimahi"]), "L2 L4 L8, P2")
		assert.Equal(t, []any{1.0, 1.0}, leads("&source_id="+a.sources["Iklan"]+"&partner_id="+a.partner["Dago"]), "L3, P4")
	})
	t.Run("a day without leads", func(t *testing.T) {
		assert.Equal(t, fields{
			"from": "2026-03-13", "to": "2026-03-13",
			"leads": 0.0, "contacted": 0.0, "qualified": 0.0, "won": 0.0, "lost": 0.0,
			"contacted_rate": nil, "qualified_rate": nil, "win_rate": nil, "closed_win_rate": nil,
			"revenue_idr": 0.0, "won_without_value": 0.0, "median_seconds_to_contact": nil,
			"won_in_period": fields{"leads": 0.0, "revenue_idr": 0.0, "without_value": 0.0},
		}, a.report("overview?from=2026-03-13&to=2026-03-13")["current"])
	})
	t.Run("won in a period", func(t *testing.T) {
		wonIn := func(section, query string) []any {
			won := a.report("overview?" + query)[section].(fields)["won_in_period"].(fields)
			return []any{won["leads"], won["revenue_idr"], won["without_value"]}
		}
		// P1 was won at the first moment of 15 March in Jakarta.
		assert.Equal(t, []any{1.0, 500_000.0, 0.0}, wonIn("current", "from=2026-03-15&to=2026-03-15"))
		assert.Equal(t, []any{0.0, 0.0, 0.0}, wonIn("current", "from=2026-03-14&to=2026-03-14"))
		assert.Equal(t, []any{1.0, 500_000.0, 0.0}, wonIn("previous", "from=2026-03-16&to=2026-03-16&compare=previous"))
		assert.Equal(t, []any{3.0, 1_500_000.0, 1.0}, wonIn("current", march+"&source_id="+a.sources["WhatsApp"]), "L1 L6 P1")
		assert.Equal(t, []any{0.0, 0.0, 0.0}, wonIn("current", march+"&partner_id="+a.partner["Cimahi"]))
	})
	t.Run("nothing closed yet", func(t *testing.T) {
		// Only L7, which is still new.
		current := a.report("overview?from=2026-03-17&to=2026-03-17")["current"].(fields)
		assert.Equal(t, []any{0.0, nil}, []any{current["win_rate"], current["closed_win_rate"]})
	})
}

// On 8 March 2026 New York goes from UTC-5 to UTC-4, so that day has 23 hours.
func TestPostgresReportsOnADayTheClocksChange(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	a.newSource(s.access, "Website")
	a.must(http.StatusOK, a.do(http.MethodPatch, "/api/v1/org", fields{"timezone": "America/New_York"}, withAccess(s.access)))
	a.now = time.Date(2026, 3, 10, 0, 0, 0, 0, time.UTC)
	s = a.signedIn(a.login("sari@renovasirapi.id", testPassword))
	a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", "created_at,contact_name,source\n" +
		"2026-03-08T04:59:59Z,Sabtu 23.59 malam,Website\n" +
		"2026-03-08T05:00:00Z,Minggu 00.00,Website\n" +
		"2026-03-09T03:59:59Z,Minggu 23.59 malam,Website\n" +
		"2026-03-09T04:00:00Z,Senin 00.00,Website\n"}))
	report := func(path string) fields {
		return a.must(http.StatusOK, a.get(analyticsPath+path, s.access))["current"].(fields)
	}

	const sunday = "from=2026-03-08&to=2026-03-08"
	assert.Equal(t, 2.0, report("overview?" + sunday)["leads"])
	days := report("timeseries?granularity=day&metric=leads&from=2026-03-07&to=2026-03-09")["buckets"]
	assert.Equal(t, []any{1.0, 2.0, 1.0}, column(days, "value"))
	cells := report("heatmap?" + sunday)["cells"].([]any)
	assert.Equal(t, []any{1.0, 1.0}, []any{cells[6*24].(fields)["leads"], cells[6*24+23].(fields)["leads"]}, "hours 0 and 23")
}

// The day a lead was won is one on the clock of the organization as well. This one has 23 hours.
func TestPostgresWonInAPeriodOnOtherClocks(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website, ads := a.newSource(s.access, "Website"), a.newSource(s.access, "Iklan")
	a.setOrg(s.access, fields{"timezone": "America/New_York"})
	a.now = time.Date(2026, 3, 10, 0, 0, 0, 0, time.UTC)
	s = a.signedIn(a.login(ownerEmail, testPassword))
	a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", "created_at,contact_name,source,won_at,value_idr\n" +
		"2026-01-05T09:00:00Z,Sabtu 23.59 malam,Website,2026-03-08T04:59:59Z,1000\n" +
		"2026-01-05T09:00:00Z,Minggu 00.00,Website,2026-03-08T05:00:00Z,20000\n" +
		"2026-01-05T09:00:00Z,Minggu 23.59 malam,Iklan,2026-03-09T03:59:59Z,\n" +
		"2026-01-05T09:00:00Z,Senin 00.00,Website,2026-03-09T04:00:00Z,300000\n"}))
	is := func(when, filter string, current, previous []any) {
		t.Helper()
		report := a.must(http.StatusOK, a.get(analyticsPath+"overview?from=2026-03-08&to=2026-03-08&compare=previous"+filter, s.access))
		for section, want := range map[string][]any{"current": current, "previous": previous} {
			numbers := report[section].(fields)
			won := numbers["won_in_period"].(fields)
			assert.Equal(t, want, []any{won["leads"], won["revenue_idr"], won["without_value"]}, "%s, %s", when, section)
			assert.Equal(t, 0.0, numbers["leads"], "nobody came in on these days")
		}
	}
	saturday, nothing := []any{1.0, 1000.0, 0.0}, []any{0.0, 0.0, 0.0}
	is("both ends of Sunday", "", []any{2.0, 20_000.0, 1.0}, saturday)
	is("one source", "&source_id="+ads, []any{1.0, 0.0, 1.0}, nothing)
	is("the source of nobody here", "&source_id="+uuid.NewString(), nothing, nothing)

	leads := map[string]string{}
	for _, item := range a.must(http.StatusOK, a.get(leadsPath, s.access))["items"].([]any) {
		leads[item.(fields)["contact_name"].(string)] = item.(fields)["id"].(string)
	}
	a.edit(s.access, leads["Minggu 23.59 malam"], fields{"value_idr": 5000, "source_id": website})
	is("a value that was filled in later", "", []any{2.0, 25_000.0, 0.0}, saturday)
	a.undo(s.access, leads["Minggu 00.00"], lastEvent(a.lead(s.access, leads["Minggu 00.00"])))
	is("not won after all", "", []any{1.0, 5000.0, 0.0}, saturday)
	a.move(s.access, leads["Minggu 00.00"], fields{"stage": "won", "value_idr": 20_000, "occurred_at": "2026-03-07T10:00"})
	is("won a day earlier than was written down", "", []any{1.0, 5000.0, 0.0}, []any{2.0, 21_000.0, 0.0})
	a.must(http.StatusNoContent, a.do(http.MethodDelete, leadsPath+"/"+leads["Sabtu 23.59 malam"], nil, withAccess(s.access)))
	is("deleted", "", []any{1.0, 5000.0, 0.0}, []any{1.0, 20_000.0, 0.0})
}

// column lists one field of every item.
func column(items any, name string) []any {
	var values []any
	for _, item := range items.([]any) {
		values = append(values, item.(fields)[name])
	}
	return values
}

func TestPostgresFunnel(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)

	stage := func(name string, reached float64, fromPrevious any, fromFirst, lost, open float64) any {
		return fields{"stage": name, "reached": reached, "from_previous": fromPrevious, "from_first": fromFirst, "lost_here": lost, "open_here": open}
	}
	report := a.report("funnel?" + comparison)
	// Where each lead stopped: new L5 (lost) and L7, contacted L4, qualified L8,
	// proposal L2 (lost), won L1, L3 and L6. Adding up from the end: 3, then 4, 5,
	// 6 and 8. L2 skipped qualified, L3 and L6 skipped two stages, and they still
	// count there.
	assert.Equal(t, fields{"from": "2026-03-09", "to": "2026-03-22", "lost": 2.0, "stages": []any{
		stage("new", 8, nil, 1, 1, 1),
		stage("contacted", 6, 6.0/8, 6.0/8, 0, 1),
		stage("qualified", 5, 5.0/6, 5.0/8, 0, 1),
		stage("proposal", 4, 4.0/5, 4.0/8, 1, 0),
		stage("won", 3, 3.0/4, 3.0/8, 0, 0),
	}}, report["current"])
	// new P3, contacted P2 (lost), qualified P4, won P1.
	assert.Equal(t, fields{"from": "2026-02-23", "to": "2026-03-08", "lost": 1.0, "stages": []any{
		stage("new", 4, nil, 1, 0, 1),
		stage("contacted", 3, 3.0/4, 3.0/4, 1, 0),
		stage("qualified", 2, 2.0/3, 2.0/4, 0, 1),
		stage("proposal", 1, 1.0/2, 1.0/4, 0, 0),
		stage("won", 1, 1.0/1, 1.0/4, 0, 0),
	}}, report["previous"])

	empty := a.report("funnel?from=2026-03-13&to=2026-03-13")["current"].(fields)["stages"]
	assert.Equal(t, []any{0.0, 0.0, 0.0, 0.0, 0.0}, column(empty, "reached"))
	assert.Equal(t, []any{nil, nil, nil, nil, nil}, column(empty, "from_first"))
}

func TestPostgresTimeseries(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	values := func(granularity, metric, period string) []any {
		return column(a.report("timeseries?granularity=" + granularity + "&metric=" + metric + "&" + period)["current"].(fields)["buckets"], "value")
	}

	// 9/3 L1 L2, 10/3 L3, 11/3 L4, 15/3 L5, 16/3 L6, 17/3 L7, 22/3 L8.
	assert.Equal(t, []any{2.0, 1.0, 1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0}, values("day", "leads", march))

	both := a.report("timeseries?granularity=week&metric=leads&" + comparison)
	assert.Equal(t, []any{
		fields{"start": "2026-03-09", "end": "2026-03-15", "value": 5.0},
		fields{"start": "2026-03-16", "end": "2026-03-22", "value": 3.0},
	}, both["current"].(fields)["buckets"])
	assert.Equal(t, []any{
		fields{"start": "2026-02-23", "end": "2026-03-01", "value": 1.0},
		fields{"start": "2026-03-02", "end": "2026-03-08", "value": 3.0},
	}, both["previous"].(fields)["buckets"])

	// The first week has L1 to L5, the second L6 to L8.
	for metric, want := range map[string][]any{
		"contacted_rate": {4.0 / 5, 2.0 / 3},
		"qualified_rate": {3.0 / 5, 2.0 / 3},
		"win_rate":       {2.0 / 5, 1.0 / 3},
		"revenue_idr":    {3_000_000.0, 0.0},
		// Minutes 10, 30, 120, 240: 75. Then 20 and 1800: 910.
		"median_seconds_to_contact": {4500.0, 54600.0},
	} {
		assert.Equal(t, want, values("week", metric, march), metric)
	}
	// Nobody came in on 13 March, and L7 on the 17th was never contacted.
	assert.Equal(t, []any{nil}, values("day", "win_rate", "from=2026-03-13&to=2026-03-13"))
	assert.Equal(t, []any{nil}, values("day", "median_seconds_to_contact", "from=2026-03-17&to=2026-03-17"))

	t.Run("buckets are cut to the period", func(t *testing.T) {
		// Tuesday to Tuesday: L3 L4 L5, then L6 L7.
		assert.Equal(t, []any{
			fields{"start": "2026-03-10", "end": "2026-03-15", "value": 3.0},
			fields{"start": "2026-03-16", "end": "2026-03-17", "value": 2.0},
		}, a.report("timeseries?granularity=week&metric=leads&from=2026-03-10&to=2026-03-17")["current"].(fields)["buckets"])
		// P1, then P2 P3 P4.
		assert.Equal(t, []any{
			fields{"start": "2026-02-23", "end": "2026-02-28", "value": 1.0},
			fields{"start": "2026-03-01", "end": "2026-03-08", "value": 3.0},
		}, a.report("timeseries?granularity=month&metric=leads&from=2026-02-23&to=2026-03-08")["current"].(fields)["buckets"])
	})
	t.Run("a week shared by both periods", func(t *testing.T) {
		// Thursday 12 to Sunday 15 March has L5, the four days before L1 to L4.
		split := a.report("timeseries?granularity=week&metric=leads&from=2026-03-12&to=2026-03-15&compare=previous")
		assert.Equal(t, []any{1.0}, column(split["current"].(fields)["buckets"], "value"))
		assert.Equal(t, []any{
			fields{"start": "2026-03-08", "end": "2026-03-08", "value": 1.0},
			fields{"start": "2026-03-09", "end": "2026-03-11", "value": 4.0},
		}, split["previous"].(fields)["buckets"])
	})

	assert.Equal(t, []string{"granularity unknown_granularity"}, a.fieldCodes(a.get(analyticsPath+"timeseries?granularity=hour&metric=leads&"+march, a.access)))
	assert.Equal(t, []string{"metric unknown_metric"}, a.fieldCodes(a.get(analyticsPath+"timeseries?granularity=day&metric=cost&"+march, a.access)))
}

func TestPostgresBreakdown(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	// L6 is the only won lead without a value, from WhatsApp and Dago.
	item := func(id, name any, leads, share, contacted, won, lost, revenue, withoutValue float64, winRate, closedWinRate, median any) any {
		return fields{
			"id": id, "name": name, "leads": leads, "share": share, "contacted": contacted, "won": won, "lost": lost, "revenue_idr": revenue,
			"won_without_value": withoutValue,
			"win_rate":          winRate, "closed_win_rate": closedWinRate, "median_seconds_to_contact": median,
		}
	}
	items := func(section any) any { return section.(fields)["items"] }

	report := a.report("breakdown?by=source&" + comparison)
	assert.Equal(t, []any{
		// L1 L2 L5 L6 L8. Won L1 L6, lost L2 L5. Minutes 10, 20, 30, 1800: 25.
		item(a.sources["WhatsApp"], "WhatsApp", 5, 5.0/8, 4, 2, 2, 1_000_000, 1, 2.0/5, 2.0/4, 1500.0),
		// L3 L4 L7. Won L3, none lost. Minutes 120 and 240: 180.
		item(a.sources["Iklan"], "Iklan", 3, 3.0/8, 2, 1, 0, 2_000_000, 0, 1.0/3, 1.0/1, 10800.0),
	}, items(report["current"]))
	assert.Equal(t, []any{
		// As many leads each, so by name. P3 P4 are open: nothing to divide by.
		item(a.sources["Iklan"], "Iklan", 2, 2.0/4, 1, 0, 0, 0, 0, 0.0/2, nil, 10800.0),
		// P1 won, P2 lost. Minutes 5 and 60: 32.5.
		item(a.sources["WhatsApp"], "WhatsApp", 2, 2.0/4, 2, 1, 1, 500_000, 0, 1.0/2, 1.0/2, 1950.0),
	}, items(report["previous"]))

	assert.Equal(t, []any{
		// L2 L4 L8, lost L2. Minutes 30, 240, 1800.
		item(a.partner["Cimahi"], "Cimahi", 3, 3.0/8, 3, 0, 1, 0, 0, 0.0/3, 0.0/1, 14400.0),
		// L1 L3 L6, all won. Minutes 10, 20, 120.
		item(a.partner["Dago"], "Dago", 3, 3.0/8, 3, 3, 0, 3_000_000, 1, 3.0/3, 3.0/3, 1200.0),
		// L5 L7, lost L5. Nobody was contacted.
		item(nil, nil, 2, 2.0/8, 0, 0, 1, 0, 0, 0.0/2, 0.0/1, nil),
	}, items(a.report("breakdown?by=partner&" + march)["current"]))

	// Shares are of the leads that pass the filter: L3 with Dago, L4 with Cimahi
	// and L7 with nobody.
	filtered := items(a.report("breakdown?by=partner&" + march + "&source_id=" + a.sources["Iklan"])["current"])
	assert.Equal(t, []any{1.0 / 3, 1.0 / 3, 1.0 / 3}, column(filtered, "share"))
	assert.Empty(t, items(a.report("breakdown?by=source&from=2026-03-13&to=2026-03-13")["current"]))

	assert.Equal(t, []string{"by unknown_by"}, a.fieldCodes(a.get(analyticsPath+"breakdown?by=city&"+march, a.access)))
}

func TestPostgresResponseTime(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	bucket := func(from float64, to any, leads, won, lost float64, rate any) any {
		return fields{"from_seconds": from, "to_seconds": to, "leads": leads, "won": won, "lost": lost, "win_rate": rate}
	}

	report := a.report("response-time?" + comparison)
	// Minutes 10, 20, 30, 120, 240, 1800. The p90 is at position 0.9 x 5 = 4.5,
	// halfway between 240 and 1800: 1020 minutes, 61200 seconds. L4 waited exactly
	// 4 hours, which starts the next bucket. L5 and L7 were never contacted, and L5 was
	// lost.
	assert.Equal(t, fields{
		"from": "2026-03-09", "to": "2026-03-22", "leads": 8.0, "not_contacted": 2.0, "lost_without_contact": 1.0,
		"median_seconds": 4500.0, "p90_seconds": 61200.0,
		"buckets": []any{
			bucket(0, 300.0, 0, 0, 0, nil),
			bucket(300, 900.0, 1, 1, 0, 1.0/1),
			bucket(900, 3600.0, 2, 1, 1, 1.0/2),
			bucket(3600, 14400.0, 1, 1, 0, 1.0/1),
			bucket(14400, 86400.0, 1, 0, 0, 0.0/1),
			bucket(86400, nil, 1, 0, 0, 0.0/1),
		},
	}, report["current"])

	// Minutes 5, 60, 180. The p90 is at position 0.9 x 2 = 1.8: 60 + 0.8 x 120 =
	// 156 minutes, 9360 seconds.
	previous := report["previous"].(fields)
	assert.Equal(t, []any{4.0, 1.0, 0.0, 3600.0},
		[]any{previous["leads"], previous["not_contacted"], previous["lost_without_contact"], previous["median_seconds"]}, "P3 is still new")
	assert.InDelta(t, 9360, previous["p90_seconds"], 1e-6)
	assert.Equal(t, []any{0.0, 1.0, 0.0, 2.0, 0.0, 0.0}, column(previous["buckets"], "leads"))

	empty := a.report("response-time?from=2026-03-13&to=2026-03-13")["current"].(fields)
	assert.Equal(t, []any{0.0, 0.0, 0.0, nil, nil},
		[]any{empty["leads"], empty["not_contacted"], empty["lost_without_contact"], empty["median_seconds"], empty["p90_seconds"]})
	assert.Len(t, empty["buckets"], 6)
}

func TestPostgresHeatmap(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	busy := func(section any) map[[2]float64]float64 {
		cells := section.(fields)["cells"].([]any)
		require.Len(t, cells, 7*24)
		found := map[[2]float64]float64{}
		for i, c := range cells {
			cell := c.(fields)
			at := [2]float64{cell["weekday"].(float64), cell["hour"].(float64)}
			require.Equal(t, [2]float64{float64(i/24 + 1), float64(i % 24)}, at, "in order")
			if leads := cell["leads"].(float64); leads > 0 {
				found[at] = leads
			}
		}
		return found
	}

	report := a.report("heatmap?" + comparison)
	assert.Equal(t, map[[2]float64]float64{
		{1, 0}: 1, {1, 9}: 2, // L1, then L2 and L6
		{2, 9}: 2, {3, 19}: 1, {7, 23}: 2, // L3 and L7, L4, L5 and L8
	}, busy(report["current"]))
	assert.Equal(t, map[[2]float64]float64{{1, 0}: 1, {3, 10}: 1, {4, 10}: 1, {7, 23}: 1}, busy(report["previous"]), "P1, P3, P4, P2")
}

func TestPostgresCohorts(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	week := func(start, end string, leads float64, within ...any) any {
		return fields{"start": start, "end": end, "leads": leads, "won_7d": within[0], "won_14d": within[1], "won_30d": within[2]}
	}
	won := func(count float64, share any) any { return fields{"count": count, "share": share} }

	// Now is 5 April, 12:00. The first week is over on 16 March, 0:00. 14 days after
	// that is 30 March, 30 days after it is 15 April and still to come. For the
	// second week 7 days are over on 30 March and 14 days on 6 April.
	report := a.report("cohorts?" + comparison)
	assert.Equal(t, []any{
		// Of L1 to L5, L1 was won after 3 days and L3 after 10.
		week("2026-03-09", "2026-03-15", 5, won(1, 1.0/5), won(2, 2.0/5), won(2, nil)),
		// Of L6 to L8, L6 was won after 1 day.
		week("2026-03-16", "2026-03-22", 3, won(1, 1.0/3), won(1, nil), won(1, nil)),
	}, report["current"].(fields)["cohorts"])
	assert.Equal(t, []any{
		// P1 was won after 20 days.
		week("2026-02-23", "2026-03-01", 1, won(0, 0.0/1), won(0, 0.0/1), won(1, 1.0/1)),
		// Over on 9 March, 0:00, and 30 days after that is 8 April.
		week("2026-03-02", "2026-03-08", 3, won(0, 0.0/3), won(0, 0.0/3), won(0, nil)),
	}, report["previous"].(fields)["cohorts"])

	t.Run("exactly when the days are over", func(t *testing.T) {
		share := func() any {
			cohorts := a.report("cohorts?cohort=week&from=2026-03-16&to=2026-03-22")["current"].(fields)["cohorts"].([]any)
			return cohorts[0].(fields)["won_14d"].(fields)["share"]
		}
		// 6 April 00:00 in Jakarta, minus a second.
		a.now = time.Date(2026, 4, 5, 16, 59, 59, 0, time.UTC)
		a.access = a.signedIn(a.login("sari@renovasirapi.id", testPassword)).access
		assert.Nil(t, share())
		a.now = a.now.Add(time.Second)
		assert.Equal(t, 1.0/3, share())
	})
	assert.Equal(t, []string{"cohort unknown_cohort"}, a.fieldCodes(a.get(analyticsPath+"cohorts?cohort=month&"+march, a.access)))
}

// Five more leads, moved by hand. N1 to N3 are in the current period and make it 11
// leads, N4 and N5 are in the one before and make it 6.
//
//	     came in          source    partner  first contact         outcome
//	N1   Thu 12/3 10:00   Iklan     Dago     4 h, when it was lost   lost at once
//	N2   Thu 12/3 10:00   WhatsApp  -        never                   lost at once
//	N3   Thu 12/3 10:00   Iklan     Cimahi   4 min                   lost after contacted
//	N4   Mon 2/3  10:00   WhatsApp  -        never                   lost at once
//	N5   Mon 2/3  10:00   Iklan     Cimahi   30 h, when it was lost  lost at once
func (a reportAPI) loseMore() {
	a.t.Helper()
	lead := func(day, source, partner string) string {
		body := fields{"created_at": day + "T10:00"}
		if partner != "" {
			body["partner_id"] = a.partner[partner]
		}
		return a.newLead(a.access, a.sources[source], body)
	}
	a.move(a.access, lead("2026-03-12", "Iklan", "Dago"), fields{"stage": "lost", "was_contacted": true, "occurred_at": "2026-03-12T14:00"})
	a.move(a.access, lead("2026-03-12", "WhatsApp", ""), fields{"stage": "lost", "was_contacted": false, "occurred_at": "2026-03-12T14:00"})
	n3 := lead("2026-03-12", "Iklan", "Cimahi")
	a.move(a.access, n3, fields{"stage": "contacted", "occurred_at": "2026-03-12T10:04"})
	a.move(a.access, n3, fields{"stage": "lost", "occurred_at": "2026-03-13T10:00"})
	a.move(a.access, lead("2026-03-02", "WhatsApp", ""), fields{"stage": "lost", "was_contacted": false, "occurred_at": "2026-03-03T16:00"})
	a.move(a.access, lead("2026-03-02", "Iklan", "Cimahi"), fields{"stage": "lost", "was_contacted": true, "occurred_at": "2026-03-03T16:00"})
}

// The pages put numbers of several reports next to each other, so they have to be
// about the same leads.
func TestPostgresReportsAddUp(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	a.loseMore()

	type counts struct {
		leads, contacted, lost float64
		// Lost without a contact.
		ignored float64
		// Lost per time to contact, from below 5 minutes to over a day.
		lostAfter []any
		// Contacted. Those without leads are not there, nil is no partner.
		sources, partners map[any]float64
	}
	sum := func(values []any) (total float64) {
		for _, value := range values {
			total += value.(float64)
		}
		return total
	}
	contacted := func(section any) map[any]float64 {
		found := map[any]float64{}
		for _, item := range section.(fields)["items"].([]any) {
			found[item.(fields)["name"]] = item.(fields)["contacted"].(float64)
		}
		return found
	}
	whatsApp, ads := "&source_id="+a.sources["WhatsApp"], "&source_id="+a.sources["Iklan"]
	dago, cimahi := "&partner_id="+a.partner["Dago"], "&partner_id="+a.partner["Cimahi"]
	none := []any{0.0, 0.0, 0.0, 0.0, 0.0, 0.0}

	for _, tt := range []struct {
		name, query       string
		current, previous counts
	}{
		{
			"everything", comparison,
			// Not contacted: L5, L7, N2. Lost: L2, L5, N1, N2, N3.
			counts{11, 8, 5, 2, []any{1.0, 0.0, 1.0, 0.0, 1.0, 0.0}, map[any]float64{"WhatsApp": 4, "Iklan": 4}, map[any]float64{"Dago": 4, "Cimahi": 4, nil: 0}},
			// Not contacted: P3, N4. Lost: P2, N4, N5.
			counts{6, 4, 3, 1, []any{0.0, 1.0, 0.0, 0.0, 0.0, 1.0}, map[any]float64{"WhatsApp": 2, "Iklan": 2}, map[any]float64{"Dago": 2, "Cimahi": 2, nil: 0}},
		},
		{
			"a source", comparison + whatsApp,
			// L1 L2 L5 L6 L8 N2, then P1 P2 N4.
			counts{6, 4, 3, 2, []any{0.0, 0.0, 1.0, 0.0, 0.0, 0.0}, map[any]float64{"WhatsApp": 4}, map[any]float64{"Dago": 2, "Cimahi": 2, nil: 0}},
			counts{3, 2, 2, 1, []any{0.0, 1.0, 0.0, 0.0, 0.0, 0.0}, map[any]float64{"WhatsApp": 2}, map[any]float64{"Dago": 1, "Cimahi": 1, nil: 0}},
		},
		{
			"a partner", comparison + cimahi,
			// L2 L4 L8 N3, then P2 N5.
			counts{4, 4, 2, 0, []any{1.0, 0.0, 1.0, 0.0, 0.0, 0.0}, map[any]float64{"WhatsApp": 2, "Iklan": 2}, map[any]float64{"Cimahi": 4}},
			counts{2, 2, 2, 0, []any{0.0, 1.0, 0.0, 0.0, 0.0, 1.0}, map[any]float64{"WhatsApp": 1, "Iklan": 1}, map[any]float64{"Cimahi": 2}},
		},
		{
			"a source and a partner", comparison + ads + dago,
			// L3 N1, then P4.
			counts{2, 2, 1, 0, []any{0.0, 0.0, 0.0, 0.0, 1.0, 0.0}, map[any]float64{"Iklan": 2}, map[any]float64{"Dago": 2}},
			counts{1, 1, 0, 0, none, map[any]float64{"Iklan": 1}, map[any]float64{"Dago": 1}},
		},
		{
			// Nobody came in on 13 March, and N1 to N3 the day before.
			"an empty day after another", "from=2026-03-13&to=2026-03-13&compare=previous",
			counts{0, 0, 0, 0, none, map[any]float64{}, map[any]float64{}},
			counts{3, 2, 3, 1, []any{1.0, 0.0, 0.0, 0.0, 1.0, 0.0}, map[any]float64{"WhatsApp": 0, "Iklan": 2}, map[any]float64{"Dago": 1, "Cimahi": 1, nil: 0}},
		},
	} {
		t.Run(tt.name, func(t *testing.T) {
			overview, funnel := a.report("overview?"+tt.query), a.report("funnel?"+tt.query)
			waits := a.report("response-time?" + tt.query)
			bySource, byPartner := a.report("breakdown?by=source&"+tt.query), a.report("breakdown?by=partner&"+tt.query)
			for section, want := range map[string]counts{"current": tt.current, "previous": tt.previous} {
				all, wait := overview[section].(fields), waits[section].(fields)
				ignored := funnel[section].(fields)["stages"].([]any)[0].(fields)["lost_here"].(float64)
				lostAfter := column(wait["buckets"], "lost")
				sources, partners := contacted(bySource[section]), contacted(byPartner[section])
				assert.Equal(t, want, counts{
					all["leads"].(float64), all["contacted"].(float64), all["lost"].(float64), ignored, lostAfter, sources, partners,
				}, section)

				for by, items := range map[string]map[any]float64{"source": sources, "partner": partners} {
					var total float64
					for _, one := range items {
						total += one
					}
					assert.Equal(t, all["contacted"], total, "%s: contacted by %s", section, by)
				}
				assert.Equal(t, all["lost"], sum(lostAfter)+ignored, "%s: lost with and without a contact", section)
				assert.Equal(t, all["contacted"], sum(column(wait["buckets"], "leads")), "%s: contacted by wait", section)
				assert.Equal(t, want.leads-want.contacted, wait["not_contacted"], section)
			}
		})
	}
}

// A lead that is lost the moment it comes in, and the only one of the period.
func TestPostgresReportsOfALeadLostAtOnce(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)

	for _, tt := range []struct {
		name, day string
		contacted bool
		count     float64
		// No time at all is a time, unlike no contact.
		median        any
		reached, lost []any
		// Of the group that starts at 0 seconds.
		winRate any
	}{
		{"contacted", "2026-03-13", true, 1, 0.0, []any{1.0, 1.0, 0.0, 0.0, 0.0}, []any{0.0, 1.0, 0.0, 0.0, 0.0}, 0.0},
		{"not contacted", "2026-03-14", false, 0, nil, []any{1.0, 0.0, 0.0, 0.0, 0.0}, []any{1.0, 0.0, 0.0, 0.0, 0.0}, nil},
	} {
		t.Run(tt.name, func(t *testing.T) {
			at := tt.day + "T10:00"
			lead := a.newLead(a.access, a.sources["Iklan"], fields{"created_at": at})
			a.move(a.access, lead, fields{"stage": "lost", "was_contacted": tt.contacted, "occurred_at": at})
			current := func(report string) fields {
				return a.report(report + "from=" + tt.day + "&to=" + tt.day)["current"].(fields)
			}

			assert.Equal(t, fields{
				"from": tt.day, "to": tt.day,
				"leads": 1.0, "contacted": tt.count, "qualified": 0.0, "won": 0.0, "lost": 1.0,
				"contacted_rate": tt.count, "qualified_rate": 0.0, "win_rate": 0.0, "closed_win_rate": 0.0,
				"revenue_idr": 0.0, "won_without_value": 0.0, "median_seconds_to_contact": tt.median,
				"won_in_period": fields{"leads": 0.0, "revenue_idr": 0.0, "without_value": 0.0},
			}, current("overview?"))

			stages := current("funnel?")["stages"]
			assert.Equal(t, tt.reached, column(stages, "reached"))
			assert.Equal(t, tt.lost, column(stages, "lost_here"))
			assert.Equal(t, []any{0.0, 0.0, 0.0, 0.0, 0.0}, column(stages, "open_here"))

			for by, id := range map[string]any{"source": a.sources["Iklan"], "partner": nil} {
				items := current("breakdown?by=" + by + "&")["items"].([]any)
				require.Len(t, items, 1, by)
				item := items[0].(fields)
				assert.Equal(t, []any{id, 1.0, tt.count, 1.0, tt.median},
					[]any{item["id"], item["leads"], item["contacted"], item["lost"], item["median_seconds_to_contact"]}, by)
			}

			waits := current("response-time?")
			assert.Equal(t, []any{1.0, 1 - tt.count, 1 - tt.count, tt.median, tt.median},
				[]any{waits["leads"], waits["not_contacted"], waits["lost_without_contact"], waits["median_seconds"], waits["p90_seconds"]})
			assert.Equal(t, []any{tt.count, 0.0, 0.0, 0.0, 0.0, 0.0}, column(waits["buckets"], "leads"))
			assert.Equal(t, []any{tt.count, 0.0, 0.0, 0.0, 0.0, 0.0}, column(waits["buckets"], "lost"))
			assert.Equal(t, []any{tt.winRate, nil, nil, nil, nil, nil}, column(waits["buckets"], "win_rate"))
		})
	}
}

// The other organization has the same leads, and sources and partners with the same names.
func TestPostgresReportsWithIDsOfAnotherOrganization(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	budi := a.signedIn(a.login("budi@biliar88.id", testPassword)).access
	theirs := func(path, name string) string {
		for _, item := range a.must(http.StatusOK, a.get(path, budi))["items"].([]any) {
			if item.(fields)["name"] == name {
				return item.(fields)["id"].(string)
			}
		}
		require.Fail(t, "nothing is called "+name)
		return ""
	}
	source, partner := theirs(sourcesPath, "WhatsApp"), theirs(partnersPath, "Dago")

	for name, filter := range map[string]string{
		"source":                       "&source_id=" + source,
		"partner":                      "&partner_id=" + partner,
		"their source and our partner": "&source_id=" + source + "&partner_id=" + a.partner["Dago"],
		"our source and their partner": "&source_id=" + a.sources["WhatsApp"] + "&partner_id=" + partner,
	} {
		t.Run(name, func(t *testing.T) {
			for _, section := range []string{"current", "previous"} {
				report := func(path string) fields { return a.report(path + comparison + filter)[section].(fields) }
				overview := report("overview?")
				assert.Equal(t, []any{0.0, 0.0, 0.0, nil, nil},
					[]any{overview["leads"], overview["contacted"], overview["lost"], overview["contacted_rate"], overview["median_seconds_to_contact"]}, section)
				assert.Empty(t, report("breakdown?by=source&")["items"], section)
				assert.Empty(t, report("breakdown?by=partner&")["items"], section)
				waits := report("response-time?")
				assert.Equal(t, []any{0.0, 0.0, 0.0, nil}, []any{waits["leads"], waits["not_contacted"], waits["lost_without_contact"], waits["p90_seconds"]}, section)
				assert.Equal(t, []any{0.0, 0.0, 0.0, 0.0, 0.0, 0.0}, column(waits["buckets"], "lost"), section)
				assert.Equal(t, []any{0.0, 0.0, 0.0, 0.0, 0.0}, column(report("funnel?")["stages"], "open_here"), section)
			}
			assert.Empty(t, a.must(http.StatusOK, a.get(leadsPath+"?"+march+filter, a.access))["items"])
		})
	}
}

// The pages link the open leads of a stage to the list of leads, which has to show
// exactly those. On 8 March 2026 the clocks change in New York, so there the first day
// of the period has 23 hours.
func TestPostgresOpenLeadsAreThoseOfTheList(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	a.now = time.Date(2026, 4, 5, 5, 0, 0, 0, time.UTC)

	// The period is 8 to 21 March, and the 14 days before it start on 22 February.
	// Every stage has a lead in the first and one in the last minute, one right before and
	// one right after the period, and in the middle one more than the stage before it.
	var file strings.Builder
	file.WriteString("contact_name,source,partner,created_at,contacted_at,qualified_at,proposal_at,won_at,lost_at\n")
	open := []string{"new", "contacted", "qualified", "proposal"}
	add := func(name, source, partner, cameIn string, moves int, outcome string) {
		var times [3]string
		for i := range moves {
			times[i] = fmt.Sprintf("2026-04-01 1%d:00", i)
		}
		fmt.Fprintf(&file, "%s,%s,%s,%s,%s,%s\n", name, source, partner, cameIn, strings.Join(times[:], ","), outcome)
	}
	for i, stage := range open {
		add(stage+" before", "Iklan", "Dago", "2026-03-07 23:59:59", i, ",")
		add(stage+" first", "Website", "Dago", "2026-03-08 00:00", i, ",")
		for n := range i + 1 {
			add(fmt.Sprintf("%s %d", stage, n+1), "Website", "", "2026-03-12 12:00", i, ",")
		}
		add(stage+" last", "Iklan", "Cimahi", "2026-03-21 23:59", i, ",")
		add(stage+" after", "Website", "Cimahi", "2026-03-22 00:00", i, ",")
		// These got as far, but are not there now.
		add(stage+" lost", "Website", "Dago", "2026-03-12 12:00", i, ",2026-04-02 10:00")
		add(stage+" won", "Website", "Dago", "2026-03-12 12:00", i, "2026-04-02 10:00,")
	}

	for i, zone := range []string{"Asia/Jakarta", "Asia/Jayapura", "America/New_York"} {
		t.Run(zone, func(t *testing.T) {
			access := a.register(fmt.Sprintf("sari%d@renovasirapi.id", i), "Renovasi Rapi").access
			a.setOrg(access, fields{"timezone": zone})
			website, ads := a.newSource(access, "Website"), a.newSource(access, "Iklan")
			dago, cimahi := a.newPartner(access, "Dago"), a.newPartner(access, "Cimahi")
			job := a.must(http.StatusCreated, a.post(importsPath, access, csvFile{"prospek.csv", file.String()}))
			// Six per stage, and 1 + 2 + 3 + 4 in the middle.
			require.EqualValues(t, 4*6+10, job["ok_rows"])

			const period = "from=2026-03-08&to=2026-03-21"
			one := []any{1.0, 1.0, 1.0, 1.0}
			for _, tt := range []struct {
				name, query string
				// Open leads that are new, contacted, qualified and at proposal.
				want []any
			}{
				{"all", period, []any{3.0, 4.0, 5.0, 6.0}},
				{"a source", period + "&source_id=" + website, []any{2.0, 3.0, 4.0, 5.0}},
				{"the source of the last minute", period + "&source_id=" + ads, one},
				{"the partner of the first minute", period + "&partner_id=" + dago, one},
				{"a source and a partner", period + "&source_id=" + ads + "&partner_id=" + cimahi, one},
				{"no leads", period + "&source_id=" + ads + "&partner_id=" + dago, []any{0.0, 0.0, 0.0, 0.0}},
				{"the first day", "from=2026-03-08&to=2026-03-08", one},
				{"the last day", "from=2026-03-21&to=2026-03-21", one},
				{"the days before", "from=2026-02-22&to=2026-03-07", one},
			} {
				report := a.must(http.StatusOK, a.get(analyticsPath+"funnel?"+tt.query, access))["current"].(fields)
				assert.Equal(t, tt.want, column(report["stages"], "open_here")[:4], tt.name)
				for i, stage := range open {
					list := a.must(http.StatusOK, a.get(leadsPath+"?limit=100&"+tt.query+"&stage="+stage, access))
					assert.EqualValues(t, tt.want[i], len(list["items"].([]any)), "%s: %s", tt.name, stage)
				}
			}
			both := a.must(http.StatusOK, a.get(analyticsPath+"funnel?"+period+"&compare=previous", access))
			assert.Equal(t, one, column(both["previous"].(fields)["stages"], "open_here")[:4], "the period before")
		})
	}
}

// Leads come and go, and the first one decides which periods can be compared with.
func TestPostgresFirstLead(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	a.now = time.Date(2026, 3, 20, 5, 0, 0, 0, time.UTC)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")
	website, ads := a.newSource(s.access, "Website"), a.newSource(s.access, "Iklan")
	dago, cimahi := a.newPartner(s.access, "Dago"), a.newPartner(s.access, "Cimahi")
	// Older than all others, but of another organization.
	budi := a.register("budi@biliar88.id", "Biliar 88")
	a.newLead(budi.access, a.newSource(budi.access, "Website"), fields{"created_at": "2025-01-01T09:00"})

	// Leads came in during this period, and none during the one before.
	const period = "from=2026-03-01&to=2026-03-15&compare=previous"
	first := func(t *testing.T, want any, filters ...string) {
		t.Helper()
		for _, path := range reports {
			for _, filter := range append(filters, "") {
				report := a.must(http.StatusOK, a.get(analyticsPath+path+period+filter, s.access))
				assert.Contains(t, report, "first_lead_at", path)
				assert.Equal(t, want, report["first_lead_at"], path+filter)
			}
		}
	}
	remove := func(lead string) {
		a.must(http.StatusNoContent, a.do(http.MethodDelete, leadsPath+"/"+lead, nil, withAccess(s.access)))
	}

	first(t, nil)
	late := a.newLead(s.access, ads, fields{"created_at": "2026-03-10T12:00", "partner_id": dago})
	first(t, "2026-03-10T05:00:00Z")
	// Midnight in Jakarta, and still the day before in New York.
	early := a.newLead(s.access, website, fields{"created_at": "2026-03-09T00:00"})
	first(t, "2026-03-08T17:00:00Z", "&source_id="+ads, "&partner_id="+dago, "&source_id="+ads+"&partner_id="+cimahi, "&source_id="+uuid.NewString())

	t.Run("the moment is the same in every timezone, the day is not", func(t *testing.T) {
		leads := func(day string) any {
			return a.must(http.StatusOK, a.get(analyticsPath+"overview?from="+day+"&to="+day, s.access))["current"].(fields)["leads"]
		}
		assert.Equal(t, []any{0.0, 1.0}, []any{leads("2026-03-08"), leads("2026-03-09")})
		a.setOrg(s.access, fields{"timezone": "America/New_York"})
		assert.Equal(t, []any{1.0, 0.0}, []any{leads("2026-03-08"), leads("2026-03-09")})
		first(t, "2026-03-08T17:00:00Z")
		a.setOrg(s.access, fields{"timezone": "Asia/Jakarta"})
	})

	a.move(s.access, early, fields{"stage": "lost", "was_contacted": false})
	first(t, "2026-03-08T17:00:00Z")
	a.edit(s.access, late, fields{"created_at": "2026-03-01T09:00"})
	first(t, "2026-03-01T02:00:00Z")
	remove(late)
	first(t, "2026-03-08T17:00:00Z")
	remove(early)
	first(t, nil)
}

// Five more leads. W1, W2, W3 and W5 are in the current period, W4 in the one before.
//
//	W1  Thu 12/3  WhatsApp  Cimahi  won, value unknown
//	W2  Thu 12/3  Iklan     -       won, value unknown
//	W3  Thu 12/3  Iklan     Dago    won, value 0, which is known
//	W4  Mon 2/3   Iklan     Dago    won, value unknown
//	W5  Thu 12/3  WhatsApp  -       lost, value unknown
func TestPostgresWonWithoutValueAddsUp(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	lead := func(day, source, partner string, end fields) string {
		body := fields{"created_at": day + "T10:00"}
		if partner != "" {
			body["partner_id"] = a.partner[partner]
		}
		id := a.newLead(a.access, a.sources[source], body)
		a.move(a.access, id, end)
		return id
	}
	unknown := fields{"stage": "won", "value_idr": nil}
	w1 := lead("2026-03-12", "WhatsApp", "Cimahi", unknown)
	w2 := lead("2026-03-12", "Iklan", "", unknown)
	lead("2026-03-12", "Iklan", "Dago", fields{"stage": "won", "value_idr": 0})
	lead("2026-03-02", "Iklan", "Dago", unknown)
	lead("2026-03-12", "WhatsApp", "", fields{"stage": "lost", "was_contacted": true})

	type counts struct {
		all float64
		// Those without leads are not there, nil is no partner.
		sources, partners map[any]float64
	}
	perItem := func(section any) map[any]float64 {
		found := map[any]float64{}
		for _, item := range section.(fields)["items"].([]any) {
			found[item.(fields)["name"]] = item.(fields)["won_without_value"].(float64)
		}
		return found
	}
	for _, tt := range []struct {
		name, filter      string
		current, previous counts
	}{
		{
			// L6 W1 W2, then W4.
			"everything", "",
			counts{3, map[any]float64{"WhatsApp": 2, "Iklan": 1}, map[any]float64{"Dago": 1, "Cimahi": 1, nil: 1}},
			counts{1, map[any]float64{"WhatsApp": 0, "Iklan": 1}, map[any]float64{"Dago": 1, "Cimahi": 0, nil: 0}},
		},
		{
			// L6 W1. Before it only P1 and P2, one of them won with a value.
			"a source", "&source_id=" + a.sources["WhatsApp"],
			counts{2, map[any]float64{"WhatsApp": 2}, map[any]float64{"Dago": 1, "Cimahi": 1, nil: 0}},
			counts{0, map[any]float64{"WhatsApp": 0}, map[any]float64{"Dago": 0, "Cimahi": 0}},
		},
		{
			// L6, then W4.
			"a partner", "&partner_id=" + a.partner["Dago"],
			counts{1, map[any]float64{"WhatsApp": 1, "Iklan": 0}, map[any]float64{"Dago": 1}},
			counts{1, map[any]float64{"WhatsApp": 0, "Iklan": 1}, map[any]float64{"Dago": 1}},
		},
	} {
		t.Run(tt.name, func(t *testing.T) {
			overview := a.report("overview?" + comparison + tt.filter)
			bySource, byPartner := a.report("breakdown?by=source&"+comparison+tt.filter), a.report("breakdown?by=partner&"+comparison+tt.filter)
			for section, want := range map[string]counts{"current": tt.current, "previous": tt.previous} {
				assert.Equal(t, want, counts{
					overview[section].(fields)["won_without_value"].(float64), perItem(bySource[section]), perItem(byPartner[section]),
				}, section)
			}
		})
	}

	t.Run("until the value is known or the lead is not won any more", func(t *testing.T) {
		is := func(missing, revenue float64) {
			t.Helper()
			current := a.report("overview?" + march)["current"].(fields)
			assert.Equal(t, []any{missing, revenue}, []any{current["won_without_value"], current["revenue_idr"]})
		}
		is(3, 3_000_000)
		a.edit(a.access, w1, fields{"value_idr": 2_000_000})
		is(2, 5_000_000)
		a.undo(a.access, w2, lastEvent(a.lead(a.access, w2)))
		is(1, 5_000_000)
	})
}

// Respons, Ringkasan and the list of leads tell those who still wait from those lost
// without a contact, each from a report or a list of its own.
func TestPostgresLostWithoutContactIsTheSameEverywhere(t *testing.T) {
	t.Parallel()
	a := newReportAPI(t)
	a.loseMore()

	check := func(t *testing.T, query, filter string, current, previous [2]float64) {
		t.Helper()
		waits, funnel := a.report("response-time?"+query+"&compare=previous"+filter), a.report("funnel?"+query+"&compare=previous"+filter)
		for section, want := range map[string][2]float64{"current": current, "previous": previous} {
			wait := waits[section].(fields)
			lost, missing := wait["lost_without_contact"].(float64), wait["not_contacted"].(float64)
			assert.Equal(t, want, [2]float64{missing - lost, lost}, "%s: still waiting, and lost", section)

			bar := funnel[section].(fields)["stages"].([]any)[0].(fields)
			assert.Equal(t, want, [2]float64{bar["open_here"].(float64), bar["lost_here"].(float64)}, "%s: the first bar", section)

			list := func(stage string) []any {
				path := fmt.Sprintf("%s?limit=100&stage=%s&from=%s&to=%s%s", leadsPath, stage, wait["from"], wait["to"], filter)
				return a.must(http.StatusOK, a.get(path, a.access))["items"].([]any)
			}
			var ignored float64
			for _, contact := range column(list("lost"), "first_contacted_at") {
				if contact == nil {
					ignored++
				}
			}
			assert.Equal(t, want, [2]float64{float64(len(list("new"))), ignored}, "%s: the lists", section)
		}
	}
	whatsApp, ads := "&source_id="+a.sources["WhatsApp"], "&source_id="+a.sources["Iklan"]
	for _, tt := range []struct {
		name, query, filter string
		// Still waiting, and lost without a contact.
		current, previous [2]float64
	}{
		{"everything", march, "", [2]float64{1, 2}, [2]float64{1, 1}},                          // L7, L5 N2. P3, N4.
		{"a source", march, whatsApp, [2]float64{0, 2}, [2]float64{0, 1}},                      // L5 N2. N4.
		{"the other source", march, ads, [2]float64{1, 0}, [2]float64{1, 0}},                   // L7. P3.
		{"a partner", march, "&partner_id=" + a.partner["Cimahi"], [2]float64{}, [2]float64{}}, // Everybody was contacted.
		{"a source and a partner", march, ads + "&partner_id=" + a.partner["Dago"], [2]float64{}, [2]float64{}},
		{"a day with a lost one", "from=2026-03-15&to=2026-03-15", "", [2]float64{0, 1}, [2]float64{}},         // L5.
		{"a day with an open one", "from=2026-03-17&to=2026-03-17", "", [2]float64{1, 0}, [2]float64{}},        // L7, and L6 the day before.
		{"an empty day after a lost one", "from=2026-03-13&to=2026-03-13", "", [2]float64{}, [2]float64{0, 1}}, // N2.
	} {
		t.Run(tt.name, func(t *testing.T) { check(t, tt.query, tt.filter, tt.current, tt.previous) })
	}

	t.Run("after the one who waits was lost, and after that was undone", func(t *testing.T) {
		l7 := a.must(http.StatusOK, a.get(leadsPath+"?from=2026-03-17&to=2026-03-17", a.access))["items"].([]any)[0].(fields)["id"].(string)
		lost := a.move(a.access, l7, fields{"stage": "lost", "was_contacted": false})
		check(t, march, "", [2]float64{0, 3}, [2]float64{1, 1})
		a.undo(a.access, l7, lastEvent(lost))
		check(t, march, "", [2]float64{1, 2}, [2]float64{1, 1})
	})
}
