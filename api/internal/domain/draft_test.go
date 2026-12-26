package domain

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLeadDraftClean(t *testing.T) {
	now := time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)
	day := func(n int) time.Time { return now.AddDate(0, 0, n) }
	amount := func(n int64) *int64 { return &n }

	tests := []struct {
		name   string
		change func(d *LeadDraft)
		want   []string
	}{
		{"complete", func(*LeadDraft) {}, nil},
		{"no phone", func(d *LeadDraft) { d.Phone = " " }, nil},
		{"no name", func(d *LeadDraft) { d.ContactName = "  " }, []string{"contact_name required"}},
		{"no source", func(d *LeadDraft) { d.Source = "" }, []string{"source required"}},
		{"long name", func(d *LeadDraft) { d.ContactName = strings.Repeat("é", 121) }, []string{"contact_name too_long"}},
		{"longest name", func(d *LeadDraft) { d.ContactName = strings.Repeat("é", 120) }, nil},
		{"NUL byte", func(d *LeadDraft) { d.ExternalID = "a\x00b" }, []string{"external_id invalid"}},
		{"not UTF-8", func(d *LeadDraft) { d.Partner = "a\xffb" }, []string{"partner invalid"}},
		{"bad phone", func(d *LeadDraft) { d.Phone = "0812" }, []string{"contact_phone invalid_phone"}},
		{"negative value", func(d *LeadDraft) { d.ValueIDR = amount(-1) }, []string{"value_idr out_of_range"}},
		{"huge value", func(d *LeadDraft) { d.ValueIDR = amount(1_000_000_000_001) }, []string{"value_idr out_of_range"}},
		{"future", func(d *LeadDraft) { d.CreatedAt = day(1); d.Later = nil }, []string{"created_at in_future"}},
		{"year mistyped", func(d *LeadDraft) { d.CreatedAt = time.Date(206, 3, 1, 0, 0, 0, 0, time.UTC) }, []string{"created_at too_old"}},
		{"stage before the lead", func(d *LeadDraft) { d.Later[0].At = day(-11) }, []string{"contacted_at out_of_order"}},
		{"won and lost", func(d *LeadDraft) { d.Later = append(d.Later, StageTime{StageLost, day(-1)}) }, []string{"lost_at stage_not_allowed"}},
		{"everything at once", func(d *LeadDraft) { d.ContactName, d.Source, d.Phone = "", "", "x" }, []string{"contact_name required", "source required", "contact_phone invalid_phone"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			d := LeadDraft{
				ExternalID: " WEB-2381 ", ContactName: " Wahyu Prasetyo", Phone: "0812-3456-7890", Source: "Website",
				ValueIDR: amount(1_275_000), CreatedAt: day(-10),
				Later: []StageTime{{StageContacted, day(-9)}, {StageWon, day(-2)}},
			}
			tt.change(&d)
			var got []string
			for _, f := range d.Clean(now) {
				got = append(got, f.Field+" "+f.Code)
			}
			assert.Equal(t, tt.want, got)
		})
	}

	t.Run("text and phone are cleaned, a fast clock is forgiven", func(t *testing.T) {
		d := LeadDraft{ExternalID: " WEB-2381 ", ContactName: " Wahyu ", Source: "Website", Phone: "0812-3456-7890", CreatedAt: now.Add(4 * time.Minute)}
		assert.Empty(t, d.Clean(now))
		assert.Equal(t, LeadDraft{ExternalID: "WEB-2381", ContactName: "Wahyu", Source: "Website", Phone: "6281234567890", CreatedAt: now}, d)
	})
}

func TestParseMoment(t *testing.T) {
	jayapura := time.FixedZone("WIT", 9*60*60)
	at := func(hour, minute, second int) time.Time {
		return time.Date(2026, 3, 2, hour, minute, second, 0, time.UTC)
	}
	for text, want := range map[string]time.Time{
		"2026-03-02T09:00":          at(0, 0, 0),
		"2026-03-02T09:00:42":       at(0, 0, 42),
		"2026-03-02T09:00:00+07:00": at(2, 0, 0),
		"2026-03-02T09:00:00Z":      at(9, 0, 0),
		// The day before in UTC.
		"2026-03-02T08:59": time.Date(2026, 3, 1, 23, 59, 0, 0, time.UTC),
	} {
		got, ok := ParseMoment(text, jayapura)
		assert.True(t, ok, text)
		assert.Equal(t, want, got, text)
	}
	for _, text := range []string{"", "kemarin", "2026-03-02", "02/03/2026 09:00", "2026-02-30T09:00", "2026-03-02T25:00", "2026-03-02T09:00 WIB"} {
		_, ok := ParseMoment(text, jayapura)
		assert.False(t, ok, text)
	}
}

func TestMoveTime(t *testing.T) {
	// The last event was at 09:00:42 and a half.
	last := time.Date(2026, 3, 2, 9, 0, 42, 500_000_000, time.UTC)
	minute := last.Truncate(time.Minute)
	now := minute.Add(time.Hour)
	for _, tt := range []struct {
		name     string
		at, want time.Time
		code     string
	}{
		{"the minute of the last event", minute, last, ""},
		{"exactly the last event", last, last, ""},
		{"earlier in that minute, with seconds", minute.Add(41 * time.Second), time.Time{}, "out_of_order"},
		{"the minute before", minute.Add(-time.Minute), time.Time{}, "out_of_order"},
		{"the minute after", minute.Add(time.Minute), minute.Add(time.Minute), ""},
		{"now", now, now, ""},
		{"a fast clock", now.Add(5 * time.Minute), now, ""},
		{"later than a fast clock", now.Add(5*time.Minute + time.Second), time.Time{}, "in_future"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			got, err := MoveTime(tt.at, last, now)
			if tt.code == "" {
				require.NoError(t, err)
				assert.Equal(t, tt.want, got)
				return
			}
			var invalid *ValidationError
			require.ErrorAs(t, err, &invalid)
			assert.Equal(t, "occurred_at "+tt.code, invalid.Fields[0].Field+" "+invalid.Fields[0].Code)
		})
	}
}
