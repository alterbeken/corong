package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"strings"
)

const (
	apiKeyStart     = "corong_"
	apiKeyPrefixLen = len(apiKeyStart) + 8
)

// NewAPIKey returns the key to show once, the part that identifies it, and the
// hash to store. Like refresh tokens it is random, so a fast hash is enough.
func NewAPIKey() (key, prefix string, hash []byte) {
	prefix = apiKeyStart + strings.ToLower(rand.Text()[:8])
	key = prefix + "_" + strings.ToLower(rand.Text())
	return key, prefix, hashAPIKey(key)
}

// APIKeyPrefix returns the identifying part of key, or false if it does not
// look like one of ours.
func APIKeyPrefix(key string) (string, bool) {
	if !strings.HasPrefix(key, apiKeyStart) || len(key) <= apiKeyPrefixLen || key[apiKeyPrefixLen] != '_' {
		return "", false
	}
	return key[:apiKeyPrefixLen], true
}

func APIKeyMatches(key string, hash []byte) bool {
	return subtle.ConstantTimeCompare(hashAPIKey(key), hash) == 1
}

func hashAPIKey(key string) []byte {
	sum := sha256.Sum256([]byte(key))
	return sum[:]
}
