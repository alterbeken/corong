package service

import (
	"encoding/csv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

func TestHarmless(t *testing.T) {
	for cell, want := range map[string]string{
		"":                       "",
		"Wahyu Prasetyo":         "Wahyu Prasetyo",
		"WEB-1047":               "WEB-1047",
		"Toko A+B = C @ Bandung": "Toko A+B = C @ Bandung",
		"6281234567890":          "6281234567890",
		"Rizal; Hendra":          "Rizal; Hendra",

		"=1+1":              "'=1+1",
		"+62 8•• ••• 7890":  "'+62 8•• ••• 7890",
		"-2+3":              "'-2+3",
		"@SUM(A1)":          "'@SUM(A1)",
		"\t=1+1":            "'\t=1+1",
		"\r=1+1":            "'\r=1+1",
		"\n=1+1":            "'\n=1+1",
		"\tWahyu":           "'\tWahyu",
		"  =1+1":            "'  =1+1",
		"Wahyu;=1+1;Rizal":  "Wahyu;'=1+1;Rizal",
		"=1;-2;;@A1; +3":    "'=1;'-2;;'@A1;' +3",
		`=HYPERLINK("a";1)`: `'=HYPERLINK("a";1)`,
		`x;"=1+1;`:          `x;'"=1+1;`,
		`"=1+1`:             `'"=1+1`,
		"x;\u00a0=1+1":      "x;'\u00a0=1+1",
		"\u200b=1+1":        "'\u200b=1+1",
		"＝1+1":              "'＝1+1",
		"Wahyu\n=1+1":       "Wahyu\n'=1+1",
		"Wahyu\r\n=1+1":     "Wahyu\r\n'=1+1",
	} {
		assert.Equal(t, want, harmless(cell), "%q", cell)
	}
}

// This is how Excel with Indonesian settings takes the file apart.
func TestExportFileSplitAtSemicolons(t *testing.T) {
	names := []string{`x;=1+1`, `x;"=cmd|' /C calc'!A0;`, `x;""=1+1`, `";=1+1`, "x;\u00a0\"=1+1"}
	rows := make([]queries.GetLeadRow, len(names))
	for i, name := range names {
		rows[i] = queries.GetLeadRow{Lead: queries.Lead{ContactName: name}, SourceName: "Website"}
	}
	file, err := exportFile(rows, nil, time.UTC)
	require.NoError(t, err)
	parts := strings.FieldsFunc(string(file), func(r rune) bool { return r == ';' || r == '\n' })
	assert.Greater(t, len(parts), 2*len(names))
	for _, part := range parts {
		start := strings.TrimLeft(part, "\" \u00a0")
		assert.False(t, strings.HasPrefix(start, "="), "%q", part)
	}
}

// Every column with text goes through harmless, and quotes, commas and line
// breaks stay within their cell.
func TestExportFile(t *testing.T) {
	jakarta, err := time.LoadLocation("Asia/Jakarta")
	require.NoError(t, err)
	created := time.Date(2026, 2, 1, 17, 0, 0, 0, time.UTC)
	contacted, value := created.Add(90*time.Minute), int64(1_275_000)
	formula, phone := "=1+1", "81312345678"
	rows := []queries.GetLeadRow{
		{
			Lead: queries.Lead{
				ID: domain.LeadID{1}, ExternalID: &formula, ContactName: "=1+1", ContactPhone: &phone, ValueIdr: &value,
				CurrentStage: domain.StageContacted, CreatedAt: created, FollowUpOn: &created,
			},
			SourceName: "=1+1", PartnerName: &formula,
		},
		{Lead: queries.Lead{ContactName: "Wahyu, \"Bengkel\"\r\n=1+1", CurrentStage: domain.StageNew, CreatedAt: created}, SourceName: "Website"},
	}
	file, err := exportFile(rows, map[domain.LeadID]history{
		{1}: {reached: map[domain.Stage]time.Time{domain.StageContacted: contacted}, lost: domain.Lost{Reason: domain.LostForOther, Text: "x;=1+1"}},
	}, jakarta)
	require.NoError(t, err)

	text, hasMark := strings.CutPrefix(string(file), byteOrderMark)
	assert.True(t, hasMark)
	got, err := csv.NewReader(strings.NewReader(text)).ReadAll()
	require.NoError(t, err)
	assert.Equal(t, [][]string{
		exportColumns,
		{"'=1+1", "2026-02-02 00:00:00", "'=1+1", "0081312345678", "'=1+1", "'=1+1", "1275000", "2026-02-02 01:30:00", "", "", "", "", "Lainnya: x;'=1+1", "2026-02-01", "contacted"},
		// The reader makes one character of a line break in a cell.
		{"", "2026-02-02 00:00:00", "Wahyu, \"Bengkel\"\n'=1+1", "", "Website", "", "", "", "", "", "", "", "", "", "new"},
	}, got)
}
