//go:build integration

package handler

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPostgresReferenceData(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	s := a.register("sari@renovasirapi.id", "Renovasi Rapi")

	source := a.newSource(s.access, " Iklan Instagram ")
	a.newSource(s.access, "Website")
	partner := a.newPartner(s.access, "Tukang Pak Darma")

	t.Run("listed by name", func(t *testing.T) {
		items := a.must(http.StatusOK, a.get(sourcesPath, s.access))["items"].([]any)
		require.Len(t, items, 2)
		assert.Equal(t, "Iklan Instagram", items[0].(map[string]any)["name"], "trimmed")
	})
	t.Run("a change leaves the rest as it is", func(t *testing.T) {
		changed := a.must(http.StatusOK, a.do(http.MethodPatch, sourcesPath+"/"+source, map[string]any{"kind": "ads"}, withAccess(s.access)))
		assert.Equal(t, map[string]any{"id": source, "name": "Iklan Instagram", "kind": "ads"}, changed)
		off := a.must(http.StatusOK, a.do(http.MethodPatch, partnersPath+"/"+partner, map[string]any{"active": false}, withAccess(s.access)))
		assert.Equal(t, map[string]any{"id": partner, "name": "Tukang Pak Darma", "active": false}, off)
	})
	t.Run("refused", func(t *testing.T) {
		assert.Equal(t, []string{"name taken"}, a.fieldCodes(a.post(sourcesPath, s.access, map[string]any{"name": "WEBSITE", "kind": "ads"})))
		assert.Equal(t, []string{"name taken"}, a.fieldCodes(a.do(http.MethodPatch, sourcesPath+"/"+source, map[string]any{"name": "website"}, withAccess(s.access))))
		assert.Equal(t, []string{"name taken"}, a.fieldCodes(a.post(partnersPath, s.access, map[string]any{"name": "tukang pak darma"})))
		assert.Equal(t, []string{"kind unknown_kind"}, a.fieldCodes(a.post(sourcesPath, s.access, map[string]any{"name": "Radio", "kind": "radio"})))
		assert.Equal(t, []string{"name required"}, a.fieldCodes(a.post(partnersPath, s.access, map[string]any{"name": "  "})))
	})
}

// What a viewer may not do has to be refused for every one of these, and work
// for an admin.
func TestPostgresViewerChangesNothing(t *testing.T) {
	t.Parallel()
	a := newTestAPI(t)
	const owner = "sari@renovasirapi.id"
	s := a.register(owner, "Renovasi Rapi")
	source := a.newSource(s.access, "Website")
	partner := a.newPartner(s.access, "Tukang Pak Darma")
	lead := a.newLead(s.access, source, nil)
	key := a.newKey(s.access, false)
	file := csvFile{"prospek.csv", "created_at,contact_name,source\n2026-01-05,Wahyu,Website\n"}
	imported := a.must(http.StatusCreated, a.post(importsPath, s.access, file))["id"].(string)

	viewer := a.addMember(owner, "maria@hitungbuku.id", "viewer")
	admin := a.addMember(owner, "bagus@renovasirapi.id", "admin")

	for _, tt := range []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, sourcesPath, map[string]any{"name": "Baru", "kind": "ads"}},
		{http.MethodPatch, sourcesPath + "/" + source, map[string]any{"kind": "ads"}},
		{http.MethodPost, partnersPath, map[string]any{"name": "Baru"}},
		{http.MethodPatch, partnersPath + "/" + partner, map[string]any{"active": false}},
		{http.MethodPost, leadsPath, map[string]any{"contact_name": "Rizal", "source_id": source}},
		{http.MethodPost, leadsPath + "/" + lead + "/events", map[string]any{"stage": "contacted"}},
		{http.MethodDelete, leadsPath + "/" + lead, nil},
		{http.MethodGet, keysPath, nil},
		{http.MethodPost, keysPath, map[string]any{"name": "Baru"}},
		{http.MethodDelete, keysPath + "/" + key.id, nil},
		{http.MethodPost, importsPath, csvFile{"lain.csv", file.content + "2026-01-06,Rizal,Website\n"}},
		{http.MethodGet, importsPath + "/" + imported, nil},
		{http.MethodGet, importsPath + "/template.csv", nil},
	} {
		t.Run(tt.method+" "+tt.path, func(t *testing.T) {
			assert.Equal(t, http.StatusForbidden, a.do(tt.method, tt.path, tt.body, withAccess(viewer.access)).Code)
			assert.Less(t, a.do(tt.method, tt.path, tt.body, withAccess(admin.access)).Code, 300)
		})
	}
	for _, path := range []string{sourcesPath, partnersPath, leadsPath} {
		assert.Equal(t, http.StatusOK, a.get(path, viewer.access).Code, path)
	}
}
