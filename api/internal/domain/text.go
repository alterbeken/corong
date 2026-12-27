package domain

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// cleanText takes out what turns the direction of the text after it, which comes along with
// numbers copied from an address book, and trims the rest. Text that nobody can see is none.
func cleanText(text string) string {
	// Map would hide what the caller still has to refuse.
	if !utf8.ValidString(text) {
		return text
	}
	text = strings.TrimSpace(strings.Map(func(r rune) rune {
		if (r >= '\u202a' && r <= '\u202e') || (r >= '\u2066' && r <= '\u2069') {
			return -1
		}
		return r
	}, text))
	if !strings.ContainsFunc(text, func(r rune) bool { return !invisible(r) }) {
		return ""
	}
	return text
}

func invisible(r rune) bool {
	return unicode.IsSpace(r) || unicode.In(r, unicode.Cf, unicode.Other_Default_Ignorable_Code_Point, unicode.Variation_Selector)
}
