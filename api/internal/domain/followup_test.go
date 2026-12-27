package domain

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestContactDaysAreThoseOfTheOrganization(t *testing.T) {
	jakarta := time.FixedZone("WIB", 7*60*60)
	for _, now := range []time.Time{
		time.Date(2026, 12, 26, 17, 0, 0, 0, time.UTC),
		time.Date(2026, 12, 27, 16, 59, 59, 0, time.UTC),
	} {
		days := ContactDaysAt(now, jakarta)
		assert.Equal(t, time.Date(2026, 12, 27, 0, 0, 0, 0, time.UTC), days.Today)
		assert.True(t, days.QuietFrom.Equal(time.Date(2026, 11, 27, 0, 0, 0, 0, jakarta)), "27 November is 30 days ago")
		assert.True(t, days.QuietTo.Equal(time.Date(2026, 12, 21, 0, 0, 0, 0, jakarta)), "20 December is 7 days ago")
	}
}

func TestContactDaysWithoutMidnight(t *testing.T) {
	santiago, err := time.LoadLocation("America/Santiago")
	require.NoError(t, err)
	// On 6 September 2026 the clocks go from 23:59 to 1:00.
	begins := time.Date(2026, 9, 6, 1, 0, 0, 0, santiago)
	noon := func(month time.Month, day int) time.Time { return time.Date(2026, month, day, 12, 0, 0, 0, santiago) }
	assert.True(t, ContactDaysAt(noon(9, 12), santiago).QuietTo.Equal(begins))
	assert.True(t, ContactDaysAt(noon(10, 6), santiago).QuietFrom.Equal(begins))
}

func TestCheckFollowUp(t *testing.T) {
	today := time.Date(2026, 12, 27, 0, 0, 0, 0, time.UTC)
	require.NoError(t, CheckFollowUp(today, today))
	require.NoError(t, CheckFollowUp(today.AddDate(1, 0, 0), today))
	require.ErrorContains(t, CheckFollowUp(today.AddDate(0, 0, -1), today), "in_past")
	require.ErrorContains(t, CheckFollowUp(today.AddDate(1, 0, 1), today), "too_far")
}

func TestCleanNote(t *testing.T) {
	text, err := CleanNote("  Minta contoh\r\nwarna\rdulu \n")
	require.NoError(t, err)
	assert.Equal(t, "Minta contoh\nwarna\ndulu", text)
	text, err = CleanNote("\u202a+62 812\u202c dan \u202emundur 👨\u200d👩\u200d👧")
	require.NoError(t, err)
	assert.Equal(t, "+62 812 dan mundur 👨\u200d👩\u200d👧", text, "nothing turns the text around")
	for _, nothing := range []string{"\u200b", "\u3164", "\ufeff \n", "\u202e\u2066", "\ufe0f"} {
		_, err := CleanNote(nothing)
		assert.ErrorContains(t, err, "text: required", "%q", nothing)
	}

	_, err = CleanNote(strings.Repeat("é", 1000))
	require.NoError(t, err)
	for text, code := range map[string]string{" \n ": "required", strings.Repeat("a", 1001): "too_long", "a\x00b": "invalid", "a\x1b[31mb": "invalid"} {
		_, err := CleanNote(text)
		assert.ErrorContains(t, err, code)
	}
}
