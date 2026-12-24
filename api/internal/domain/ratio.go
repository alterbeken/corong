package domain

// Ratio returns part of whole as a fraction, or nil when there is no whole. Zero
// would say that nothing succeeded, when in fact nothing was tried.
func Ratio(part, whole int64) *float64 {
	if whole == 0 {
		return nil
	}
	return new(float64(part) / float64(whole))
}
