// Package auth hashes passwords and issues the tokens that make up a session.
package auth

import (
	"bufio"
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"

	"github.com/alterbeken/corong/api/internal/domain"
)

// argon2id with the minimum OWASP recommends. 19 MiB per hash is affordable on
// a small instance. Every hash records its own parameters, so raising these
// later does not break existing passwords. Raising them also needs a rehash at
// login: old hashes would verify faster than the decoy for unknown emails.
const (
	argonMemoryKiB = 19 * 1024
	argonTime      = 2
	argonThreads   = 1
	saltLen        = 16
	keyLen         = 32
)

const (
	minPasswordLen = 10
	// Long enough for any passphrase, short enough that hashing stays cheap.
	maxPasswordLen = 200
)

//go:embed common_passwords.txt
var commonPasswords string

var errMalformedHash = errors.New("malformed password hash")

// CheckPassword applies the password policy. Length counts characters.
func CheckPassword(password, email string) error {
	switch n := utf8.RuneCountInString(password); {
	case n < minPasswordLen:
		return domain.Invalid("password", "too_short", fmt.Sprintf("must be at least %d characters", minPasswordLen))
	case n > maxPasswordLen:
		return domain.Invalid("password", "too_long", fmt.Sprintf("must be at most %d characters", maxPasswordLen))
	}

	lower := strings.ToLower(password)
	if lower == strings.ToLower(email) || isCommon(lower) {
		return domain.Invalid("password", "too_common", "is too easy to guess")
	}
	return nil
}

func isCommon(lower string) bool {
	lines := bufio.NewScanner(strings.NewReader(commonPasswords))
	for lines.Scan() {
		if lines.Text() == lower {
			return true
		}
	}
	return false
}

// HashPassword returns the hash in the usual $argon2id$ text form.
func HashPassword(password string) string {
	salt := make([]byte, saltLen)
	_, _ = rand.Read(salt) // never fails since Go 1.24, it aborts the program instead
	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemoryKiB, argonThreads, keyLen)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, argonMemoryKiB, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key))
}

// VerifyPassword reports whether password matches hash. The error means the
// stored hash is unreadable, not that the password is wrong.
func VerifyPassword(hash, password string) (bool, error) {
	parts := strings.Split(hash, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" {
		return false, errMalformedHash
	}
	if parts[2] != fmt.Sprintf("v=%d", argon2.Version) {
		return false, errMalformedHash
	}
	var memory, time uint32
	var threads uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &memory, &time, &threads); err != nil || time == 0 || threads == 0 {
		return false, errMalformedHash
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false, errMalformedHash
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(want) != keyLen {
		return false, errMalformedHash
	}

	got := argon2.IDKey([]byte(password), salt, time, memory, threads, keyLen)
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}
