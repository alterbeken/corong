package ingest

import (
	"fmt"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
)

const testMaxRows = 3

var jakarta = time.FixedZone("WIB", 7*60*60)

func TestParseCSV(t *testing.T) {
	const file = "\ufeffContact_Name;created_at;source;value_idr;contacted_at;won_at;catatan\r\n" +
		"\"Sukmawati; Ni Luh\";23/12/2026 14:05;Referral;Rp 1.275.000;2026-12-23 15:00;2026-12-24T10:00:00+08:00;tidak dibaca\r\n" +
		";;;;;;\r\n" +
		"Rizal Hutagalung;2026-12-23;Iklan\r\n"
	parsed, err := ParseCSV([]byte(file), jakarta, testMaxRows)
	require.NoError(t, err)
	rows := parsed.Rows
	require.Len(t, rows, 2)

	value := int64(1_275_000)
	assert.Equal(t, Row{Number: 2, Draft: domain.LeadDraft{
		ContactName: "Sukmawati; Ni Luh", Source: "Referral", ValueIDR: &value,
		CreatedAt: time.Date(2026, 12, 23, 7, 5, 0, 0, time.UTC),
		Later: []domain.StageTime{
			{Stage: domain.StageContacted, At: time.Date(2026, 12, 23, 8, 0, 0, 0, time.UTC)},
			{Stage: domain.StageWon, At: time.Date(2026, 12, 24, 2, 0, 0, 0, time.UTC)},
		},
	}}, rows[0])
	assert.Equal(t, 4, rows[1].Number, "the empty line counts")
	assert.Equal(t, time.Date(2026, 12, 22, 17, 0, 0, 0, time.UTC), rows[1].Draft.CreatedAt, "a date is midnight in the organization's timezone")
}

func TestParseCSVRowErrors(t *testing.T) {
	const file = "created_at,contact_name,source,value_idr,contacted_at\n" +
		"12/23/2026,Wahyu,Iklan,\"1.275,50\",kemarin\n" +
		",Wahyu,Iklan,1.5,\n"
	parsed, err := ParseCSV([]byte(file), jakarta, testMaxRows)
	require.NoError(t, err)
	rows := parsed.Rows

	var got []string
	for _, row := range rows {
		for _, e := range row.Errors {
			got = append(got, e.Field+" "+e.Code)
		}
	}
	assert.Equal(t, []string{
		"created_at invalid_time", "contacted_at invalid_time", "value_idr invalid_amount",
		"created_at required", "value_idr invalid_amount",
	}, got)
}

func TestParseCSVRefusesTheFile(t *testing.T) {
	const header = "created_at,contact_name,source\n"
	tests := []struct{ name, content, want string }{
		{"empty", " \n", "file empty_file"},
		{"only a header", header, "file no_rows"},
		{"not UTF-8", header + "2026-12-23,Ren\xe9,Iklan\n", "file not_utf8"},
		{"open quote", header + "2026-12-23,\"Wahyu,Iklan\n", "file invalid_csv"},
		{"a spreadsheet file", "PK\x03\x04", "created_at missing_column"},
		{"column twice", "created_at,contact_name,source,source\n", "source duplicate_column"},
		{"only separators", strings.Repeat(",", MaxFileBytes), "file invalid_csv"},
		{"separators around quoted line breaks", strings.Repeat(strings.Repeat(",", 900)+"\"\n\"", 2), "file invalid_csv"},
		{"too many rows", header + strings.Repeat("2026-12-23,Wahyu,Iklan\n", testMaxRows+1), "file too_many_rows"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := ParseCSV([]byte(tt.content), jakarta, testMaxRows)
			var invalid *domain.ValidationError
			require.ErrorAs(t, err, &invalid)
			assert.Equal(t, tt.want, invalid.Fields[0].Field+" "+invalid.Fields[0].Code)
		})
	}
}

func TestParseCSVCountsRowsUpToTheLimit(t *testing.T) {
	full := "created_at,contact_name,source\n" + strings.Repeat("2026-12-23,Wahyu,Iklan\n", testMaxRows)
	parsed, err := ParseCSV([]byte(full+",,\n"), jakarta, testMaxRows)
	require.NoError(t, err, "empty lines do not count")
	rows := parsed.Rows
	assert.Len(t, rows, testMaxRows)

	_, err = ParseCSV([]byte(full+"2026-12-23,Wahyu,Iklan\n"), jakarta, testMaxRows)
	var invalid *domain.ValidationError
	require.ErrorAs(t, err, &invalid)
	assert.Equal(t, "must have at most 3 rows", invalid.Fields[0].Message)
}

func TestParseCSVReportsAColumnOnce(t *testing.T) {
	_, err := ParseCSV([]byte("created_at,contact_name"+strings.Repeat(",source", 900)+"\n"), jakarta, testMaxRows)
	var invalid *domain.ValidationError
	require.ErrorAs(t, err, &invalid)
	assert.Len(t, invalid.Fields, 1)
}

func TestParseCSVAllowsSeparatorsInText(t *testing.T) {
	parsed, err := ParseCSV([]byte("created_at,contact_name,source\n2026-12-23,\""+strings.Repeat(",", 2*maxSeparators)+"\n\",Iklan\n"), jakarta, testMaxRows)
	require.NoError(t, err)
	rows := parsed.Rows
	assert.Equal(t, "Iklan", rows[0].Draft.Source)
}

func TestParseRupiah(t *testing.T) {
	for text, want := range map[string]int64{
		"1275000": 1_275_000, "1.275.000": 1_275_000, "1,275,000": 1_275_000, "Rp1.275.000": 1_275_000,
		"rp 500": 500, "Rp. 500": 500, "0": 0,
	} {
		got, ok := parseRupiah(text)
		assert.True(t, ok, text)
		assert.Equal(t, want, got, text)
	}
	for _, text := range []string{"1.5", "1.275,50", "1.275.00", "-5", "1e6", "satu juta", "Rp", "99999999999999999999"} {
		_, ok := parseRupiah(text)
		assert.False(t, ok, text)
	}
}

func TestParseCSVIgnoredColumns(t *testing.T) {
	many := func(n int) (names []string) {
		for i := range n {
			names = append(names, fmt.Sprintf("Kolom %d", i+1))
		}
		return names
	}
	const wahyu = "2026-12-23 09:00,Wahyu,Iklan"
	for _, tt := range []struct {
		name, header string
		rows         []string
		want         []string
	}{
		{"none", "", []string{wahyu}, []string{}},
		{"known ones in another case", ", External_ID ,PARTNER", []string{wahyu}, []string{}},
		{"as the file writes them", ",Catatan, Kota Asal ", []string{wahyu}, []string{"Catatan", "Kota Asal"}},
		{"twice", ",Kota,Kota, Kota ", []string{wahyu}, []string{"Kota"}},
		{"without a name", ",,  ,Kota,", []string{wahyu}, []string{"Kota"}},
		{"longest name", "," + strings.Repeat("é", 60), []string{wahyu}, []string{strings.Repeat("é", 60)}},
		{"long name", "," + strings.Repeat("é", 61), []string{wahyu}, []string{strings.Repeat("é", 60) + "…"}},
		{"a line break in the name", ",\"Kota\nAsal\"", []string{wahyu}, []string{"Kota Asal"}},
		{"control characters", ",Kota\x00Asal\x01", []string{wahyu}, []string{"Kota Asal"}},
		{"a sign that turns the text around", ",Kota\u202eAsal", []string{wahyu}, []string{"KotaAsal"}},
		{"only signs nobody sees", ",\u200b\u202e", []string{wahyu}, []string{}},
		{"twenty", "," + strings.Join(many(20), ","), []string{wahyu}, many(20)},
		{"more than twenty", "," + strings.Join(many(21), ","), []string{wahyu}, many(20)},

		{"stage says the same", ",contacted_at,won_at,Stage", []string{
			wahyu + ",,,new", wahyu + ",2026-12-23 10:00,,Contacted", wahyu + ",,2026-12-23 10:00, WON ",
		}, []string{}},
		{"stage says more than the times", ",contacted_at,won_at,Stage", []string{
			wahyu + ",,,new", wahyu + ",2026-12-23 10:00,,won",
		}, []string{"Stage"}},
		{"stage in another language", ",stage", []string{wahyu + ",baru"}, []string{"stage"}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			file := "created_at,contact_name,source" + tt.header + "\n" + strings.Join(tt.rows, "\n") + "\n"
			parsed, err := ParseCSV([]byte(file), jakarta, testMaxRows)
			require.NoError(t, err)
			assert.Equal(t, tt.want, parsed.Ignored)
		})
	}
}

// Otherwise the partners in it would be lost without a word.
func TestParseCSVReadsAColumnWithASignNobodySees(t *testing.T) {
	parsed, err := ParseCSV([]byte("created_at,contact_name,source,\u200bpartner\n2026-12-23,Wahyu,Iklan,Darma\n"), jakarta, testMaxRows)
	require.NoError(t, err)
	assert.Equal(t, "Darma", parsed.Rows[0].Draft.Partner)
	assert.Empty(t, parsed.Ignored)
}

func TestIgnoredColumnAsLongAsTheFile(t *testing.T) {
	header := []string{"Kota\u202e" + strings.Repeat("a", MaxFileBytes)}
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	names := ignored(header, false, false)
	runtime.ReadMemStats(&after)
	// Sixty characters, and one of them is not shown.
	assert.Equal(t, []string{"Kota" + strings.Repeat("a", 55) + "…"}, names)
	assert.Less(t, after.TotalAlloc-before.TotalAlloc, uint64(MaxFileBytes/10))
}

func TestParseCSVDatesWithoutATime(t *testing.T) {
	const file = "created_at,contact_name,source,contacted_at,won_at\n" +
		"2026-12-23,Wahyu,Iklan,24/12/2026,2026-12-25 00:00\n" +
		"23/12/2026 14.05,Rizal,Iklan,2026-12-23T15:00:00+07:00,\n" +
		"2026-12-23 09:00:00,Sukma,Iklan,kemarin,2026-12-25\n"
	parsed, err := ParseCSV([]byte(file), jakarta, testMaxRows)
	require.NoError(t, err)
	require.Len(t, parsed.Rows, 3)
	assert.Equal(t, map[string]bool{"created_at": true, "contacted_at": true}, parsed.Rows[0].NoClock, "midnight was written down for won_at")
	assert.Empty(t, parsed.Rows[1].NoClock)
	assert.Equal(t, map[string]bool{"won_at": true}, parsed.Rows[2].NoClock, "what is no date at all is an error instead")
}
