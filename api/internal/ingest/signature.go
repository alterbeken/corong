// Package ingest reads what other systems send: signed requests and CSV files.
package ingest

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"
	"time"

	"github.com/alterbeken/corong/api/internal/domain"
)

const signatureWindow = 5 * time.Minute

// SignedRequest is what a signature covers, and the header that carries it.
type SignedRequest struct {
	// Header looks like "t=1798000000,v1=5257a8...". It is nil if there was none,
	// which is not the same as an empty one.
	Header         *string
	IdempotencyKey string
	Body           []byte
}

// VerifySignature refuses a request that was changed, or signed too long ago.
// The time is signed, so a request cannot be sent again after the window. Within
// it the Idempotency-Key stops a repeat, and that is signed too: with a new key
// the same leads would be added again.
func VerifySignature(req SignedRequest, secret string, now time.Time) error {
	if req.Header == nil {
		return domain.ErrBadSignature
	}
	var stamp, signature string
	for part := range strings.SplitSeq(*req.Header, ",") {
		name, value, _ := strings.Cut(strings.TrimSpace(part), "=")
		switch name {
		case "t":
			stamp = value
		case "v1":
			signature = value
		}
	}
	seconds, err := strconv.ParseInt(stamp, 10, 64)
	if err != nil {
		return domain.ErrBadSignature
	}
	sent := time.Unix(seconds, 0)
	if sent.Before(now.Add(-signatureWindow)) || sent.After(now.Add(signatureWindow)) {
		return domain.ErrBadSignature
	}
	got, err := hex.DecodeString(signature)
	if err != nil || !hmac.Equal(got, mac(stamp, req.IdempotencyKey, secret, req.Body)) {
		return domain.ErrBadSignature
	}
	return nil
}

// Sign returns the header a sender would use at the given time.
func Sign(secret, idempotencyKey string, body []byte, at time.Time) string {
	stamp := strconv.FormatInt(at.Unix(), 10)
	return "t=" + stamp + ",v1=" + hex.EncodeToString(mac(stamp, idempotencyKey, secret, body))
}

// mac separates the parts with line breaks. A header cannot contain one, so no
// text can move from the key to the body or back.
func mac(stamp, idempotencyKey, secret string, body []byte) []byte {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(stamp + "\n" + idempotencyKey + "\n"))
	m.Write(body)
	return m.Sum(nil)
}
