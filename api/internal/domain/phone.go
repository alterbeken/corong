package domain

import "strings"

// Longest number E.164 allows. Eight digits is the shortest Indonesian landline
// with its area code.
const (
	minPhoneDigits = 8
	maxPhoneDigits = 15
)

// NormalizePhone turns the ways people write a number into one: digits only,
// starting with the country code. A number without one is Indonesian.
func NormalizePhone(input string) (string, bool) {
	input = strings.TrimSpace(input)
	international := strings.HasPrefix(input, "+")
	var b strings.Builder
	for i, r := range input {
		switch {
		case r >= '0' && r <= '9':
			b.WriteRune(r)
		case strings.ContainsRune(" -.()", r), r == '+' && i == 0:
		default:
			return "", false
		}
	}
	digits := b.String()
	switch {
	case international:
	case strings.HasPrefix(digits, "00"):
		digits = digits[2:]
	case strings.HasPrefix(digits, "0"):
		digits = "62" + digits[1:]
	case strings.HasPrefix(digits, "8"):
		// Spreadsheets drop the leading zero of 0812.
		digits = "62" + digits
	}
	if len(digits) < minPhoneDigits || len(digits) > maxPhoneDigits || digits[0] == '0' {
		return "", false
	}
	return digits, true
}

// MaskPhone leaves enough to recognize a number one already knows.
func MaskPhone(digits string) string {
	last := digits[max(0, len(digits)-4):]
	if strings.HasPrefix(digits, "628") {
		return "+62 8•• ••• " + last
	}
	return "••• ••• " + last
}
