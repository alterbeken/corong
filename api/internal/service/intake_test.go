package service

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestDirectory(t *testing.T) {
	const twoSpaces, plain, hidden = "Iklan  Instagram", "Iklan Instagram", "Iklan\u00a0\u200bInstagram"
	for name, tt := range map[string]struct {
		known []string
		asked string
		want  string
	}{
		"exact":                   {[]string{plain}, "iklan instagram", plain},
		"looks the same":          {[]string{plain}, hidden, plain},
		"stored with two spaces":  {[]string{twoSpaces}, plain, twoSpaces},
		"exact before alike":      {[]string{twoSpaces, plain}, plain, plain},
		"exact, the other way":    {[]string{plain, twoSpaces}, "iklan  instagram", twoSpaces},
		"several look like it":    {[]string{plain, twoSpaces}, hidden, ""},
		"another name":            {[]string{plain}, "IklanInstagram", ""},
		"nothing to see":          {[]string{plain}, "\u200b", ""},
		"nothing to see is known": {[]string{"\u200b"}, "\u200d", ""},
	} {
		t.Run(name, func(t *testing.T) {
			d := newDirectory[string]()
			for _, known := range tt.known {
				d.add(known, known)
			}
			got, ok := d.find(tt.asked)
			assert.Equal(t, tt.want, got)
			assert.Equal(t, tt.want != "", ok)
		})
	}
}
