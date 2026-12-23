package auth

import (
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
)

var testSecret = []byte("a test secret that is long enough")

func newSubject() Subject {
	return Subject{
		UserID:    domain.UserID(uuid.New()),
		OrgID:     domain.OrgID(uuid.New()),
		SessionID: domain.SessionID(uuid.New()),
	}
}

func TestAccessTokenRoundTripAndExpiry(t *testing.T) {
	now := time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)
	tokens := NewAccessTokens(testSecret, func() time.Time { return now })
	want := newSubject()

	token, err := tokens.Issue(want)
	require.NoError(t, err)

	now = now.Add(AccessTokenTTL - time.Second)
	got, err := tokens.Verify(token)
	require.NoError(t, err)
	assert.Equal(t, want, got)

	now = now.Add(2 * time.Second)
	_, err = tokens.Verify(token)
	assert.ErrorIs(t, err, jwt.ErrTokenExpired)
}

func TestVerifyRejectsForgedTokens(t *testing.T) {
	tokens := NewAccessTokens(testSecret, time.Now)
	subject := newSubject()
	valid := func() claims {
		return claims{
			RegisteredClaims: jwt.RegisteredClaims{
				Issuer:    issuer,
				Subject:   subject.UserID.String(),
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Minute)),
			},
			OrgID:     uuid.UUID(subject.OrgID),
			SessionID: uuid.UUID(subject.SessionID),
		}
	}
	sign := func(method jwt.SigningMethod, key any, change func(*claims)) string {
		c := valid()
		change(&c)
		token, err := jwt.NewWithClaims(method, c).SignedString(key)
		require.NoError(t, err)
		return token
	}
	same := func(*claims) {}

	_, err := tokens.Verify(sign(jwt.SigningMethodHS256, testSecret, same))
	require.NoError(t, err, "the unchanged token has to pass, or the cases below prove nothing")

	for name, token := range map[string]string{
		"other secret":    sign(jwt.SigningMethodHS256, []byte("some other secret, also long"), same),
		"alg none":        sign(jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, same),
		"other algorithm": sign(jwt.SigningMethodHS512, testSecret, same),
		"other issuer":    sign(jwt.SigningMethodHS256, testSecret, func(c *claims) { c.Issuer = "someone" }),
		"no expiry":       sign(jwt.SigningMethodHS256, testSecret, func(c *claims) { c.ExpiresAt = nil }),
		"subject no uuid": sign(jwt.SigningMethodHS256, testSecret, func(c *claims) { c.Subject = "1" }),
		"not a token":     "abc",
	} {
		t.Run(name, func(t *testing.T) {
			_, err := tokens.Verify(token)
			assert.Error(t, err)
		})
	}
}

func TestRefreshTokens(t *testing.T) {
	token, hash := NewRefreshToken()
	other, _ := NewRefreshToken()

	assert.Len(t, token, 43, "32 bytes in unpadded base64")
	assert.NotEqual(t, token, other)
	assert.Equal(t, hash, HashRefreshToken(token))
	assert.Len(t, hash, 32)
}
