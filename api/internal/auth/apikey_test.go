package auth

import (
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"

	"github.com/alterbeken/corong/api/internal/domain"
)

func TestAPIKey(t *testing.T) {
	key, prefix, hash := NewAPIKey()
	other, _, _ := NewAPIKey()

	found, ok := APIKeyPrefix(key)
	assert.True(t, ok)
	assert.Equal(t, prefix, found)
	assert.True(t, APIKeyMatches(key, hash))
	assert.False(t, APIKeyMatches(other, hash))
	assert.False(t, APIKeyMatches(key+"x", hash))

	for _, bad := range []string{"", "corong_", prefix, prefix + "x" + key, strings.ToUpper(key), "eyJhbGciOi.x.y"} {
		_, ok := APIKeyPrefix(bad)
		assert.False(t, ok, bad)
	}
}

func TestDataSecret(t *testing.T) {
	secret := DataSecret(strings.Repeat("k", 32))
	a, b := uuid.New(), uuid.New()
	const phone = "6281234567890"

	assert.Equal(t, secret.PhoneHash(domain.OrgID(a), phone), secret.PhoneHash(domain.OrgID(a), phone))
	assert.NotEqual(t, secret.PhoneHash(domain.OrgID(a), phone), secret.PhoneHash(domain.OrgID(b), phone))
	assert.NotEqual(t, secret.PhoneHash(domain.OrgID(a), phone), DataSecret("other").PhoneHash(domain.OrgID(a), phone))
	assert.NotEqual(t, secret.SigningSecret(domain.APIKeyID(a)), secret.SigningSecret(domain.APIKeyID(b)))
}
