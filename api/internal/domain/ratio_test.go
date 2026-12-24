package domain

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestRatio(t *testing.T) {
	tests := []struct {
		part, whole int64
		want        *float64
	}{
		{3, 8, new(0.375)},
		{8, 8, new(1.0)},
		{0, 8, new(0.0)},
		{0, 0, nil},
	}
	for _, tt := range tests {
		assert.Equal(t, tt.want, Ratio(tt.part, tt.whole), "%d of %d", tt.part, tt.whole)
	}
}
