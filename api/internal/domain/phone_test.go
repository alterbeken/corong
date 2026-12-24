package domain

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestNormalizePhone(t *testing.T) {
	const mobile = "6281234567890"
	tests := []struct {
		input, want string
	}{
		{"0812-3456-7890", mobile},
		{"+62 812 3456 7890", mobile},
		{"62 (812) 3456.7890", mobile},
		{"81234567890", mobile},
		{"0062 812 3456 7890", mobile},
		{" 081234567890 ", mobile},
		{"022 7301234", "62227301234"},
		{"+65 6123 4567", "6561234567"},
		{"", ""},
		{"0812", ""},
		{"0812345678901234", ""},
		{"0812 3456 789O", ""},
		{"0812+34567890", ""},
		{"+0812345678", ""},
	}
	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			got, ok := NormalizePhone(tt.input)
			assert.Equal(t, tt.want, got)
			assert.Equal(t, tt.want != "", ok)
		})
	}
}

func TestMaskPhone(t *testing.T) {
	assert.Equal(t, "+62 8•• ••• 7890", MaskPhone("6281234567890"))
	assert.Equal(t, "••• ••• 4567", MaskPhone("6561234567"))
}
