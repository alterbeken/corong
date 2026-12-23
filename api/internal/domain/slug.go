package domain

import "strings"

const maxSlugLen = 50

// Slugify turns an organization name into lowercase words joined by hyphens.
// Anything outside a-z and 0-9 separates words. A name with no such character
// at all still gets a usable slug.
func Slugify(name string) string {
	words := strings.FieldsFunc(strings.ToLower(name), func(r rune) bool {
		return (r < 'a' || r > 'z') && (r < '0' || r > '9')
	})
	slug := strings.Join(words, "-")
	if len(slug) > maxSlugLen {
		slug = strings.TrimRight(slug[:maxSlugLen], "-")
	}
	if slug == "" {
		return "org"
	}
	return slug
}
