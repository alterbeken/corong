package auth

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
)

func TestHashAndVerify(t *testing.T) {
	hash := HashPassword("kopi tubruk pagi")

	assert.True(t, strings.HasPrefix(hash, "$argon2id$v=19$m=19456,t=2,p=1$"), hash)
	assert.NotEqual(t, hash, HashPassword("kopi tubruk pagi"), "every hash has its own salt")

	ok, err := VerifyPassword(hash, "kopi tubruk pagi")
	require.NoError(t, err)
	assert.True(t, ok)

	ok, err = VerifyPassword(hash, "kopi tubruk Pagi")
	require.NoError(t, err)
	assert.False(t, ok)
}

// The hash comes from the argon2 reference implementation's test suite.
func TestVerifyUsesParametersFromHash(t *testing.T) {
	const hash = "$argon2id$v=19$m=256,t=2,p=1$c29tZXNhbHQ$nf65EOgLrQMR/uIPnA4rEsF5h7TKyQwu9U1bMCHGi/4"

	ok, err := VerifyPassword(hash, "password")
	require.NoError(t, err)
	assert.True(t, ok)
}

func TestVerifyRejectsMalformedHash(t *testing.T) {
	valid := HashPassword("kopi tubruk pagi")
	for name, hash := range map[string]string{
		"empty":           "",
		"bcrypt":          "$2a$10$abcdefghijklmnopqrstuv",
		"other version":   strings.Replace(valid, "v=19", "v=16", 1),
		"zero iterations": strings.Replace(valid, "t=2", "t=0", 1),
		"cut short":       valid[:len(valid)-8],
	} {
		t.Run(name, func(t *testing.T) {
			ok, err := VerifyPassword(hash, "kopi tubruk pagi")
			assert.False(t, ok)
			assert.ErrorIs(t, err, errMalformedHash)
		})
	}
}

func TestCheckPassword(t *testing.T) {
	const email = "sari@renovasirapi.id"
	tests := []struct {
		name     string
		password string
		code     string
	}{
		{"ok", "kopi tubruk pagi", ""},
		{"ten characters", "tukangcat7", ""},
		{"nine characters", "tukangcat", "too_short"},
		{"counts characters, not bytes", "ééééééééé", "too_short"},
		{"too long", strings.Repeat("kopi ", 41), "too_long"},
		{"common", "bismillah123", "too_common"},
		{"common in capitals", "Password123", "too_common"},
		{"same as email", "Sari@RenovasiRapi.id", "too_common"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := CheckPassword(tt.password, email)
			if tt.code == "" {
				require.NoError(t, err)
				return
			}
			var invalid *domain.ValidationError
			require.ErrorAs(t, err, &invalid)
			assert.Equal(t, "password", invalid.Fields[0].Field)
			assert.Equal(t, tt.code, invalid.Fields[0].Code)
		})
	}
}
