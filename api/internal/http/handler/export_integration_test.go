//go:build integration

package handler

import (
	"encoding/csv"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const exportPath = leadsPath + "/export.csv"

// csvRows reads a file with the byte order mark, the header included.
func csvRows(t *testing.T, rec *httptest.ResponseRecorder) [][]string {
	t.Helper()
	require.Equal(t, http.StatusOK, rec.Code, rec.Body)
	text, hasMark := strings.CutPrefix(rec.Body.String(), "\ufeff")
	require.True(t, hasMark)
	rows, err := csv.NewReader(strings.NewReader(text)).ReadAll()
	require.NoError(t, err)
	require.NotEmpty(t, rows)
	return rows
}

func TestPostgresExportHasTheLeadsOfTheList(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	website, ads := a.newSource(s.access, "Website"), a.newSource(s.access, "Iklan")
	partner := a.newPartner(s.access, "Darma")
	// 17.00 UTC is midnight in Jakarta.
	imported := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{"prospek.csv", "" +
		"external_id,created_at,contact_name,source,partner,value_idr,contacted_at,won_at\n" +
		"WEB-1,2026-02-01T16:59:59Z,Agus,Website,,,,\n" +
		"WEB-2,2026-02-01T17:00:00Z,Bambang,Website,Darma,1275000,2026-02-01T17:30:00Z,2026-02-03T02:00:00Z\n" +
		",2026-02-02T03:00:00Z,Citra,Iklan,,,,\n" +
		",2026-02-02T03:00:00Z,Dewi,Iklan,,,,\n" +
		",2026-02-02T17:00:00Z,Eko,Website,,,,\n"}))["id"].(string)
	a.newLead(s.access, website, nil)

	for _, query := range []string{
		"", "sort=created_at", "sort=-created_at", "from=2026-02-02&to=2026-02-02", "from=2026-02-03", "to=2026-02-01", "stage=won",
		"stage=new&source_id=" + website, "source_id=" + ads, "partner_id=" + partner, "q=BAMB", "q=web-1", "q=tidak+ada",
		"sort=waiting", "sort=waiting&stage=new", "lost_reason=none", "over_30=new", "over_30=quiet&sort=waiting", "import_id=" + imported, "source_id=" + uuid.NewString(), "import_id=" + uuid.NewString(),
	} {
		t.Run(query, func(t *testing.T) {
			var want []string
			for _, item := range a.must(http.StatusOK, a.get(leadsPath+"?"+query, s.access))["items"].([]any) {
				want = append(want, item.(map[string]any)["contact_name"].(string))
			}
			var got []string
			for _, row := range csvRows(t, a.get(exportPath+"?"+query, s.access))[1:] {
				got = append(got, row[2])
			}
			assert.Equal(t, want, got)
		})
	}

	rec := a.get(exportPath+"?partner_id="+partner, s.access)
	assert.Equal(t, [][]string{
		{"external_id", "created_at", "contact_name", "contact_phone", "source", "partner", "value_idr", "contacted_at", "qualified_at", "proposal_at", "won_at", "lost_at", "lost_reason", "follow_up_on", "stage"},
		{"WEB-2", "2026-02-02 00:00:00", "Bambang", "", "Website", "Darma", "1275000", "2026-02-02 00:30:00", "", "", "2026-02-03 09:00:00", "", "", "", "won"},
	}, csvRows(t, rec), "times are those of Jakarta")
	assert.Equal(t, "text/csv", rec.Header().Get("Content-Type"))
	assert.Equal(t, `attachment; filename="prospek.csv"`, rec.Header().Get("Content-Disposition"))
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))

	for query, want := range map[string]string{
		"stage=menang":                  "stage unknown_stage",
		"sort=value":                    "sort unknown_sort",
		"lost_reason=mahal":             "lost_reason unknown_reason",
		"over_30=due":                   "over_30 unknown_over_30",
		"from=2026-02-02&to=2026-02-01": "to before_from",
		"q=ab":                          "q too_short",
	} {
		assert.Equal(t, []string{want}, a.fieldCodes(a.get(exportPath+"?"+query, s.access)), query)
	}
}

func TestPostgresExportMasksPhoneNumbers(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	signedIn := a.everyRole()
	owner := signedIn["owner"].access
	a.must(http.StatusOK, a.do(http.MethodPatch, orgPath, map[string]any{"store_contact_phones": true}, withAccess(owner)))
	a.newLead(owner, a.newSource(owner, "Website"), map[string]any{"contact_phone": "0812-3456-7890"})

	for role, want := range map[string]string{
		"owner": "6281234567890", "admin": "6281234567890",
		// The plus sign would start a formula.
		"viewer": "'+62 8•• ••• 7890",
	} {
		rec := a.get(exportPath, signedIn[role].access)
		assert.Equal(t, want, csvRows(t, rec)[1][3], role)
		assert.Equal(t, role != "viewer", strings.Contains(rec.Body.String(), "3456"), role)
	}
	byPhone := exportPath + "?q=" + url.QueryEscape("0812 3456 7890")
	assert.Len(t, csvRows(t, a.get(byPhone, owner)), 2)
	assert.Len(t, csvRows(t, a.get(byPhone, signedIn["viewer"].access)), 1, "a viewer cannot find out a masked number by trying")
	assert.Equal(t, http.StatusUnauthorized, a.do(http.MethodGet, exportPath, nil).Code)
}

// Changing a file and importing it again must not turn a number into another one.
func TestPostgresExportedPhoneNumbersCanBeImported(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	phones := func(s signIn) (found []string) {
		for _, row := range csvRows(t, a.get(exportPath, s.access))[1:] {
			found = append(found, row[3])
		}
		return found
	}
	from, to := a.register(ownerEmail, "Renovasi Rapi"), a.register("budi@biliar88.id", "Biliar 88")
	source := a.newSource(from.access, "Website")
	a.newSource(to.access, "Website")
	for _, s := range []signIn{from, to} {
		a.must(http.StatusOK, a.do(http.MethodPatch, orgPath, map[string]any{"store_contact_phones": true}, withAccess(s.access)))
	}
	for _, phone := range []string{"0812 3456 7890", "+65 6123 4567", "+81 3 1234 5678"} {
		a.newLead(from.access, source, map[string]any{"contact_phone": phone})
	}
	assert.ElementsMatch(t, []string{"6281234567890", "006561234567", "0081312345678"}, phones(from))
	file := a.get(exportPath, from.access).Body.String()
	a.must(http.StatusCreated, a.post(importsPath, to.access, csvFile{"prospek.csv", file}))
	assert.ElementsMatch(t, phones(from), phones(to))
}

func TestPostgresExportRunsNoFormulas(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	source := a.newSource(s.access, "@SUM(A1)")
	partner := a.newPartner(s.access, "-1+1")
	a.newLead(s.access, source, map[string]any{
		"contact_name": `=HYPERLINK("https://jahat.example","Klik")`, "external_id": "+1;=1+1", "partner_id": partner,
	})

	row := csvRows(t, a.get(exportPath, s.access))[1]
	assert.Equal(t, []string{"'+1;'=1+1", `'=HYPERLINK("https://jahat.example","Klik")`, "'@SUM(A1)", "'-1+1"},
		[]string{row[0], row[2], row[4], row[5]})
}

func TestPostgresExportLimits(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t, func(s *testSettings) { s.maxExportRows, s.rates.Export = 2, 3 })
	s := a.register(ownerEmail, "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	for i := range 3 {
		a.newLead(s.access, source, map[string]any{"contact_name": fmt.Sprintf("Prospek %d", i)})
	}

	assert.Equal(t, []string{"rows too_many_rows"}, a.fieldCodes(a.get(exportPath, s.access)))
	assert.Len(t, csvRows(t, a.get(exportPath+"?q=prospek+1", s.access)), 2)
	a.must(http.StatusCreated, a.post(leadsPath+"/"+a.texts("SELECT id::text FROM leads WHERE contact_name = 'Prospek 0'")[0]+"/events",
		s.access, map[string]any{"stage": "won", "value_idr": nil}))
	assert.Len(t, csvRows(t, a.get(exportPath+"?stage=new", s.access)), 3, "exactly as many as allowed")
	a.mustBeLimited(a.get(exportPath+"?stage=new", s.access), "20")
	a.must(http.StatusOK, a.get(leadsPath, s.access))
	a.now = a.now.Add(20 * time.Second)
	assert.Equal(t, http.StatusOK, a.get(exportPath+"?stage=new", s.access).Code)
}

func TestPostgresExportsAreLogged(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register(ownerEmail, "Renovasi Rapi")
	viewer := a.addMember(ownerEmail, "budi@renovasirapi.id", "viewer")
	source := a.newSource(s.access, "Website")
	partner := a.newPartner(s.access, "Darma")
	a.newLead(s.access, source, map[string]any{"partner_id": partner})

	a.get(exportPath+"?stage=menang", s.access)
	csvRows(t, a.get(exportPath, viewer.access))
	entry := a.must(http.StatusOK, a.get(auditPath, s.access))["items"].([]any)[0].(map[string]any)
	assert.Equal(t, "leads.exported", entry["action"])
	assert.Equal(t, a.userID("budi@renovasirapi.id"), entry["actor"].(map[string]any)["id"])
	assert.Equal(t, map[string]any{"rows": 1.0}, entry["meta"])

	a.now = a.now.Add(time.Minute)
	imported := a.must(http.StatusCreated, a.post(importsPath, s.access, csvFile{
		"prospek.csv", "created_at,contact_name,source,partner\n2026-03-01,Wahyu,Website,Darma\n",
	}))["id"].(string)
	query := "?q=wahyu&stage=new&from=2026-03-01&to=2026-03-02&source_id=" + source + "&import_id=" + imported + "&partner_id="
	csvRows(t, a.get(exportPath+query+partner, s.access))
	entry = a.must(http.StatusOK, a.get(auditPath, s.access))["items"].([]any)[0].(map[string]any)
	assert.Equal(t, map[string]any{
		"rows": 1.0, "searched": true, "stage": "new", "from": "2026-03-01", "to": "2026-03-02", "source_id": source, "partner_id": partner, "import_id": imported,
	}, entry["meta"], "that there was a search, but not for whom")

	a.now = a.now.Add(time.Minute)
	csvRows(t, a.get(exportPath+query+noSuchUserID, s.access))
	entry = a.must(http.StatusOK, a.get(auditPath, s.access))["items"].([]any)[0].(map[string]any)
	assert.Equal(t, map[string]any{
		"rows": 0.0, "searched": true, "stage": "new", "from": "2026-03-01", "to": "2026-03-02",
	}, entry["meta"], "an ID that matches nothing may be someone else's")
	assert.Equal(t, 3, a.count("SELECT count(*) FROM audit_log WHERE action = 'leads.exported'"), "a refused one is no export")
	assert.NotContains(t, strings.ToLower(a.logs.String()), "wahyu")

	_, err := a.pool.Exec(t.Context(), "ALTER TABLE audit_log ADD CONSTRAINT closed CHECK (action <> 'leads.exported') NOT VALID")
	require.NoError(t, err)
	rec := a.get(exportPath, s.access)
	assert.Equal(t, http.StatusInternalServerError, rec.Code)
	assert.NotContains(t, rec.Body.String(), "Wahyu", "no entry, no file")
}
