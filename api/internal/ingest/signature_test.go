package ingest

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/alterbeken/corong/api/internal/domain"
)

func TestVerifySignature(t *testing.T) {
	now := time.Unix(1_798_000_000, 0)
	body := []byte(`{"leads":[]}`)
	good := Sign("rahasia", "form-7", body, now)

	// printf '1798000000\nform-7\n{"leads":[]}' | openssl dgst -sha256 -hmac rahasia
	assert.Equal(t, "t=1798000000,v1=b14f9262b74300da276170758a360b4f1d6aeaddebafa1a3984b21eec9210878", good)

	tests := []struct {
		name, header, secret, key, body string
		now                             time.Time
		ok                              bool
	}{
		{"fresh", good, "rahasia", "form-7", string(body), now, true},
		{"five minutes old", good, "rahasia", "form-7", string(body), now.Add(5 * time.Minute), true},
		{"older", good, "rahasia", "form-7", string(body), now.Add(5*time.Minute + time.Second), false},
		{"from the future", good, "rahasia", "form-7", string(body), now.Add(-5*time.Minute - time.Second), false},
		{"other body", good, "rahasia", "form-7", `{"leads":[1]}`, now, false},
		{"other key", good, "rahasia", "form-8", string(body), now, false},
		{"no key", good, "rahasia", "", string(body), now, false},
		{"line moved to the body", good, "rahasia", "", "form-7\n" + string(body), now, false},
		{"other secret", good, "lain", "form-7", string(body), now, false},
		{"time changed", "t=1798000001" + good[len("t=1798000000"):], "rahasia", "form-7", string(body), now, false},
		{"no time", good[len("t=1798000000,"):], "rahasia", "form-7", string(body), now, false},
		{"no signature", "t=1798000000", "rahasia", "form-7", string(body), now, false},
		{"not hex", "t=1798000000,v1=zz", "rahasia", "form-7", string(body), now, false},
		{"empty", "", "rahasia", "form-7", string(body), now, false},
	}
	assert.ErrorIs(t, VerifySignature(SignedRequest{IdempotencyKey: "form-7", Body: body}, "rahasia", now), domain.ErrBadSignature, "no header")
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := VerifySignature(SignedRequest{Header: &tt.header, IdempotencyKey: tt.key, Body: []byte(tt.body)}, tt.secret, tt.now)
			if tt.ok {
				assert.NoError(t, err)
			} else {
				assert.ErrorIs(t, err, domain.ErrBadSignature)
			}
		})
	}
}
