package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
)

const (
	AccessTokenTTL = 15 * time.Minute
	issuer         = "corong"
	opaqueBytes    = 32
)

// Subject is what an access token says about its holder. It has no role: the
// role is read from the database on every request, so a change applies at once.
type Subject struct {
	UserID    domain.UserID
	OrgID     domain.OrgID
	SessionID domain.SessionID
}

type claims struct {
	jwt.RegisteredClaims
	OrgID     uuid.UUID `json:"org"`
	SessionID uuid.UUID `json:"sid"`
}

// AccessTokens signs and checks access tokens with HS256. One service both
// issues and verifies them, so a public key would have no other reader.
type AccessTokens struct {
	secret []byte
	now    func() time.Time
	parser *jwt.Parser
}

func NewAccessTokens(secret []byte, now func() time.Time) *AccessTokens {
	return &AccessTokens{
		secret: secret,
		now:    now,
		parser: jwt.NewParser(
			jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
			jwt.WithIssuer(issuer),
			jwt.WithExpirationRequired(),
			jwt.WithTimeFunc(now),
		),
	}
}

func (a *AccessTokens) Issue(s Subject) (string, error) {
	now := a.now()
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims{
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    issuer,
			Subject:   s.UserID.String(),
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(AccessTokenTTL)),
		},
		OrgID:     uuid.UUID(s.OrgID),
		SessionID: uuid.UUID(s.SessionID),
	}).SignedString(a.secret)
	if err != nil {
		return "", fmt.Errorf("sign access token: %w", err)
	}
	return token, nil
}

func (a *AccessTokens) Verify(token string) (Subject, error) {
	var c claims
	if _, err := a.parser.ParseWithClaims(token, &c, func(*jwt.Token) (any, error) { return a.secret, nil }); err != nil {
		return Subject{}, fmt.Errorf("verify access token: %w", err)
	}
	userID, err := uuid.Parse(c.Subject)
	if err != nil {
		return Subject{}, errors.New("verify access token: subject is not a user id")
	}
	return Subject{
		UserID:    domain.UserID(userID),
		OrgID:     domain.OrgID(c.OrgID),
		SessionID: domain.SessionID(c.SessionID),
	}, nil
}

// NewOpaqueToken returns a value for a refresh cookie or an invite, and the hash
// to store.
func NewOpaqueToken() (token string, hash []byte) {
	b := make([]byte, opaqueBytes)
	_, _ = rand.Read(b)
	token = base64.RawURLEncoding.EncodeToString(b)
	return token, HashOpaqueToken(token)
}

// HashOpaqueToken uses plain SHA-256. Slow hashes protect guessable input, and
// 256 random bits cannot be guessed.
func HashOpaqueToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}
