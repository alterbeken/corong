package domain

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// LostReason says why a lead was lost. It is optional everywhere but in the web app.
type LostReason string

// lostReasons has the words of the web app, which are also those of the CSV file.
var lostReasons = []struct {
	reason LostReason
	words  string
}{
	{"price", "Harga"},
	{"no_reply", "Tidak membalas"},
	{"elsewhere", "Pilih tempat lain"},
	{"not_served", "Di luar layanan atau area"},
	{"only_asking", "Cuma tanya"},
	{LostForOther, "Lainnya"},
}

const (
	// LostForOther is the only reason that can have a text.
	LostForOther LostReason = "other"
	// NoLostReason is not a reason. A filter uses it for lost leads without one.
	NoLostReason LostReason = "none"

	maxLostTextLen = 100
)

func (r LostReason) Valid() bool { return r.words() != "" }

func (r LostReason) words() string {
	for _, known := range lostReasons {
		if known.reason == r {
			return known.words
		}
	}
	return ""
}

// Lost is a reason with its text. Both are empty if nobody gave one.
type Lost struct {
	Reason LostReason
	Text   string
}

// Clean trims the text and reports what is wrong.
func (l *Lost) Clean() []FieldError {
	l.Text = strings.TrimSpace(l.Text)
	reject := func(field, code, message string) []FieldError {
		return []FieldError{{Field: field, Code: code, Message: message}}
	}
	switch {
	case l.Reason != "" && !l.Reason.Valid():
		return reject("lost_reason", "unknown_reason", "is not a known reason")
	case l.Text != "" && l.Reason != LostForOther:
		return reject("lost_reason_text", "only_other", "is only possible with the reason other")
	case utf8.RuneCountInString(l.Text) > maxLostTextLen:
		return reject("lost_reason_text", "too_long", "must be at most 100 characters")
	case !utf8.ValidString(l.Text) || strings.ContainsFunc(l.Text, unicode.IsControl):
		return reject("lost_reason_text", "invalid", "must not contain control characters")
	}
	return nil
}

// Columns is how a reason is stored, with nil for what is not there.
func (l Lost) Columns() (reason *LostReason, text *string) {
	if l.Reason != "" {
		reason = &l.Reason
	}
	if l.Text != "" {
		text = &l.Text
	}
	return reason, text
}

func LostOf(reason *LostReason, text *string) Lost {
	var l Lost
	if reason != nil {
		l.Reason = *reason
	}
	if text != nil {
		l.Text = *text
	}
	return l
}

// Words is the reason in a CSV file, such as "Lainnya: pindah kota".
func (l Lost) Words() string {
	if l.Text != "" {
		return l.Reason.words() + ": " + l.Text
	}
	return l.Reason.words()
}

// ParseLost reads what Words wrote, ignoring case and extra spaces.
func ParseLost(cell string) (Lost, bool) {
	name, text, _ := strings.Cut(cell, ":")
	name = strings.Join(strings.Fields(name), " ")
	for _, known := range lostReasons {
		if strings.EqualFold(known.words, name) {
			l := Lost{known.reason, strings.TrimSpace(text)}
			return l, l.Text == "" || l.Reason == LostForOther
		}
	}
	return Lost{}, false
}
