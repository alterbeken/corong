package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
)

// DataSecret makes values that have to stay the same for as long as the data
// exists. It is not the JWT secret, because that one can be replaced any day.
type DataSecret []byte

// PhoneHash recognizes a number without storing it. There are few enough phone
// numbers to try them all, so a plain hash would not hide them from someone who
// has the database. The organization is part of the input, so two organizations
// cannot be compared.
func (s DataSecret) PhoneHash(org domain.OrgID, phone string) []byte {
	return s.derive("phone", uuid.UUID(org), phone)
}

// SigningSecret is what the holder of an API key signs requests with. It is
// computed when needed, so the database does not have it.
func (s DataSecret) SigningSecret(key domain.APIKeyID) string {
	return hex.EncodeToString(s.derive("signing", uuid.UUID(key), ""))
}

func (s DataSecret) derive(purpose string, id uuid.UUID, value string) []byte {
	mac := hmac.New(sha256.New, s)
	mac.Write([]byte(purpose))
	mac.Write(id[:])
	mac.Write([]byte(value))
	return mac.Sum(nil)
}
