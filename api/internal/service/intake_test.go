package service

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestDirectoryPrefersTheExactName(t *testing.T) {
	for _, order := range [][]string{{"Iklan  Instagram", "Iklan Instagram"}, {"Iklan Instagram", "Iklan  Instagram"}} {
		d := directory[string]{}
		for _, name := range order {
			d.add(name, name)
		}
		for asked, want := range map[string]string{
			"iklan instagram": "Iklan Instagram", "Iklan  Instagram": "Iklan  Instagram", "Iklan\u00a0\u200bInstagram": "Iklan Instagram",
		} {
			got, ok := d.find(asked)
			assert.True(t, ok)
			assert.Equal(t, want, got)
		}
		_, ok := d.find("IklanInstagram")
		assert.False(t, ok)
		_, ok = d.find("\u200b")
		assert.False(t, ok)
	}
}
