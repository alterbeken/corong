package domain

import (
	"errors"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	quietDays = 7
	oldDays   = 30
	// Further ahead is a typing mistake in the year.
	maxFollowUpYears = 1
	maxNoteLen       = 1000
)

// ErrLeadClosed means a follow-up day for a lead that was won or lost.
var ErrLeadClosed = errors.New("the lead was won or lost")

// Day is the calendar day of a moment in loc, as the start of that day in UTC. That is
// how days come from the database and from requests.
func Day(at time.Time, loc *time.Location) time.Time {
	year, month, day := at.In(loc).Date()
	return time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
}

// ContactDays are the limits of the list of who has to be contacted. They are whole days
// in the timezone of the organization, so no lead comes or goes in the middle of one.
type ContactDays struct {
	Today time.Time
	// QuietFrom is when the day 30 days ago began. What is older is not in the list.
	QuietFrom time.Time
	// QuietTo is when the day 7 days ago ended.
	QuietTo time.Time
}

func ContactDaysAt(now time.Time, loc *time.Location) ContactDays {
	year, month, day := now.In(loc).Date()
	start := func(daysAgo int) time.Time {
		at := time.Date(year, month, day-daysAgo, 0, 0, 0, 0, loc)
		// Where the clocks go forward at midnight there is no 0:00, and this is 23:00 of the
		// day before. The day begins when the clocks change.
		if at.Hour() == 23 {
			_, at = at.ZoneBounds()
		}
		return at
	}
	return ContactDays{Today: Day(now, loc), QuietFrom: start(oldDays), QuietTo: start(quietDays - 1)}
}

// CheckFollowUp says whether somebody may pick this day.
func CheckFollowUp(day, today time.Time) error {
	switch {
	case day.Before(today):
		return Invalid("follow_up_on", "in_past", "must not be before today")
	case day.After(today.AddDate(maxFollowUpYears, 0, 0)):
		return Invalid("follow_up_on", "too_far", "must be at most a year ahead")
	}
	return nil
}

// CleanNote returns the text as it is stored, with plain line breaks.
func CleanNote(text string) (string, error) {
	text = strings.TrimSpace(strings.NewReplacer("\r\n", "\n", "\r", "\n").Replace(text))
	switch {
	case text == "":
		return "", Invalid("text", "required", "is required")
	case utf8.RuneCountInString(text) > maxNoteLen:
		return "", Invalid("text", "too_long", "must be at most 1000 characters")
	case !utf8.ValidString(text) || strings.ContainsFunc(text, func(r rune) bool { return unicode.IsControl(r) && r != '\n' && r != '\t' }):
		return "", Invalid("text", "invalid", "must not contain control characters")
	}
	return text, nil
}
