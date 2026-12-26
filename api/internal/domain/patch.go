package domain

import "encoding/json"

// Patch is a field of a change that can be left out, set or emptied. A pointer
// cannot tell the first from the last.
type Patch[T any] struct {
	Set bool
	// Value is nil to empty the field.
	Value *T
}

// UnmarshalJSON only runs for a field that is there, also if it is null.
func (p *Patch[T]) UnmarshalJSON(text []byte) error {
	p.Set = true
	return json.Unmarshal(text, &p.Value)
}

// Or returns what the field is after the change.
func (p Patch[T]) Or(current *T) *T {
	if p.Set {
		return p.Value
	}
	return current
}
