package domain

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestSlugify(t *testing.T) {
	tests := []struct{ name, want string }{
		{"Renovasi Rapi", "renovasi-rapi"},
		{"  CV. Karya & Anak  ", "cv-karya-anak"},
		{"Biliar 88", "biliar-88"},
		{"Kafé Ñoño", "kaf-o-o"},
		{"日本", "org"},
		{strings.Repeat("a", 49) + " bengkel", strings.Repeat("a", 49)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, Slugify(tt.name))
		})
	}
}
