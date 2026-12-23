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

// VerifySignature checks a header such as "t=1798000000,v1=5257a8...". The time
// is part of what is signed, so a request cannot be sent again after the window.
// Within it, the Idempotency-Key is what stops a repeat, and that is not signed.
func VerifySignature(header, secret string, body []byte, now time.Time) error {
	var stamp, signature string
	for part := range strings.SplitSeq(header, ",") {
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
	if err != nil || !hmac.Equal(got, mac(stamp, secret, body)) {
		return domain.ErrBadSignature
	}
	return nil
}

// Sign returns the header a sender would use at the given time.
func Sign(secret string, body []byte, at time.Time) string {
	stamp := strconv.FormatInt(at.Unix(), 10)
	return "t=" + stamp + ",v1=" + hex.EncodeToString(mac(stamp, secret, body))
}

func mac(stamp, secret string, body []byte) []byte {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(stamp + "."))
	m.Write(body)
	return m.Sum(nil)
}
