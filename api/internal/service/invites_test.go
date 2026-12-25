package service

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestNameInMailIsNoLink(t *testing.T) {
	for name, want := range map[string]string{
		"Renovasi Rapi":                        "Renovasi Rapi",
		"CV. Maju Jaya":                        "CV. Maju Jaya",
		"Toko.com":                             "Toko. com",
		"Buka https://jahat.example/x":         "Buka https: / / jahat. example/ x",
		"halo@jahat.example":                   "halo@ jahat. example",
		"jahat\u3002example":                   "jahat\u3002 example",
		"Sari\r\n\r\nAkun diblokir\tsekarang ": "Sari Akun diblokir sekarang",
	} {
		assert.Equal(t, want, nameInMail(name))
	}
}
