package domain

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestLostReasonsInAFile(t *testing.T) {
	for _, known := range lostReasons {
		l, ok := ParseLost(Lost{Reason: known.reason}.Words())
		assert.True(t, ok, known.words)
		assert.Equal(t, Lost{Reason: known.reason}, l)
	}
	withText := Lost{LostForOther, "pindah: ke Bandung"}
	assert.Equal(t, "Lainnya: pindah: ke Bandung", withText.Words())
	for cell, want := range map[string]Lost{
		withText.Words():    withText,
		"  tidak  MEMBALAS": {Reason: "no_reply"},
		"Lainnya:":          {Reason: LostForOther},
	} {
		got, ok := ParseLost(cell)
		assert.True(t, ok, cell)
		assert.Equal(t, want, got, cell)
	}
	for _, cell := range []string{"Mahal", "Harga: terlalu mahal", "none", "", "price"} {
		_, ok := ParseLost(cell)
		assert.False(t, ok, cell)
	}
	assert.Empty(t, Lost{}.Words())
}

func TestCleanLost(t *testing.T) {
	for name, tc := range map[string]struct {
		lost Lost
		want string
	}{
		"nothing":         {Lost{}, ""},
		"a reason":        {Lost{Reason: "price"}, ""},
		"100 characters":  {Lost{LostForOther, strings.Repeat("é", 100)}, ""},
		"101 characters":  {Lost{LostForOther, strings.Repeat("é", 101)}, "too_long"},
		"unknown":         {Lost{Reason: "mahal"}, "unknown_reason"},
		"the filter":      {Lost{Reason: NoLostReason}, "unknown_reason"},
		"text with price": {Lost{"price", "x"}, "only_other"},
		"text alone":      {Lost{Text: "x"}, "only_other"},
		"line break":      {Lost{LostForOther, "a\nb"}, "invalid"},
	} {
		var code string
		for _, wrong := range tc.lost.Clean() {
			code += wrong.Code
		}
		assert.Equal(t, tc.want, code, name)
	}
}
