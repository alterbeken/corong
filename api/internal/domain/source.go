package domain

import "slices"

func ValidSourceKind(kind string) bool {
	return slices.Contains([]string{"website", "whatsapp", "referral", "ads", "other"}, kind)
}
