package domain

import (
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	maxNameLen    = 120
	maxValueIDR   = 1_000_000_000_000
	maxClockAhead = 5 * time.Minute
)

// Anything older is a typing mistake in the year.
var earliest = time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)

type StageTime struct {
	Stage Stage
	At    time.Time
}

// LeadDraft is a lead as another system or a CSV file describes it, before its
// source and partner have been looked up by name.
type LeadDraft struct {
	ExternalID  string
	ContactName string
	Phone       string
	Source      string
	Partner     string
	ValueIDR    *int64
	CreatedAt   time.Time
	// Stages the lead has reached since, in order.
	Later []StageTime
	// Lost is why the lead was lost, if somebody said so.
	Lost Lost
}

// Clean trims the text, normalizes the phone number and reports everything that
// is wrong. Field names are the ones both the API and the CSV file use.
func (d *LeadDraft) Clean(now time.Time) []FieldError {
	var wrong []FieldError
	reject := func(field, code, message string) {
		wrong = append(wrong, FieldError{Field: field, Code: code, Message: message})
	}
	text := func(field string, value *string, required bool) {
		*value = strings.TrimSpace(*value)
		switch {
		case *value == "" && required:
			reject(field, "required", "is required")
		case utf8.RuneCountInString(*value) > maxNameLen:
			reject(field, "too_long", "must be at most 120 characters")
		case !utf8.ValidString(*value) || strings.ContainsFunc(*value, unicode.IsControl):
			reject(field, "invalid", "must not contain control characters")
		}
	}
	text("external_id", &d.ExternalID, false)
	text("contact_name", &d.ContactName, true)
	text("source", &d.Source, true)
	text("partner", &d.Partner, false)

	if strings.TrimSpace(d.Phone) == "" {
		d.Phone = ""
	} else if phone, ok := NormalizePhone(d.Phone); ok {
		d.Phone = phone
	} else {
		reject("contact_phone", "invalid_phone", "must be a phone number with 8 to 15 digits")
	}
	if d.ValueIDR != nil && (*d.ValueIDR < 0 || *d.ValueIDR > maxValueIDR) {
		reject("value_idr", "out_of_range", "must be between 0 and 1,000,000,000,000")
	}

	d.CreatedAt = notAhead(d.CreatedAt, now)
	if d.CreatedAt.After(now) {
		reject("created_at", "in_future", "must not be in the future")
	}
	if d.CreatedAt.Before(earliest) {
		reject("created_at", "too_old", "must not be before the year 2000")
	}
	stage, last := StageNew, d.CreatedAt
	for i := range d.Later {
		step := &d.Later[i]
		step.At = notAhead(step.At, now)
		field := string(step.Stage) + "_at"
		switch {
		case !stage.CanMoveTo(step.Stage):
			reject(field, "stage_not_allowed", "cannot come after "+string(stage)+"_at")
		case step.At.After(now):
			reject(field, "in_future", "must not be in the future")
		case step.At.Before(last):
			reject(field, "out_of_order", "must not be before the stage that came first")
		}
		stage, last = step.Stage, step.At
	}
	if d.Lost.Reason != "" && stage != StageLost {
		reject("lost_reason", "not_lost", "is only possible with lost_at")
	}
	return append(wrong, d.Lost.Clean()...)
}

// ParseMoment reads a time someone typed. Without an offset it is what the clocks
// in loc show.
func ParseMoment(text string, loc *time.Location) (time.Time, bool) {
	// A layout with an offset does not look at loc.
	for _, layout := range []string{"2006-01-02T15:04", "2006-01-02T15:04:05", "2006-01-02T15:04Z07:00", time.RFC3339} {
		if t, err := time.ParseInLocation(layout, text, loc); err == nil {
			return t.UTC(), true
		}
	}
	return time.Time{}, false
}

// MoveTime checks when a move happened that came after last. Someone who types a
// time gives no seconds, so the minute of the last event is that same moment.
func MoveTime(at, last, now time.Time) (time.Time, error) {
	at = notAhead(at, now)
	if at.Equal(last.Truncate(time.Minute)) {
		at = last
	}
	switch {
	case at.After(now):
		return at, Invalid("occurred_at", "in_future", "must not be in the future")
	case at.Before(last):
		return at, Invalid("occurred_at", "out_of_order", "must not be before the event that came last")
	}
	return at, nil
}

// notAhead forgives a sender whose clock runs a little fast.
func notAhead(t, now time.Time) time.Time {
	if t.After(now) && t.Sub(now) <= maxClockAhead {
		return now
	}
	return t
}
