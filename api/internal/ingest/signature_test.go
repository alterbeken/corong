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
	good := Sign("rahasia", body, now)

	// printf '1798000000.{"leads":[]}' | openssl dgst -sha256 -hmac rahasia
	assert.Equal(t, "t=1798000000,v1=974b119053d5e637927cda2c9b0bbe8d25edebbe4e14985f0e4a6939715fe459", good)

	tests := []struct {
		name, header, secret, body string
		now                        time.Time
		ok                         bool
	}{
		{"fresh", good, "rahasia", string(body), now, true},
		{"five minutes old", good, "rahasia", string(body), now.Add(5 * time.Minute), true},
		{"older", good, "rahasia", string(body), now.Add(5*time.Minute + time.Second), false},
		{"from the future", good, "rahasia", string(body), now.Add(-5*time.Minute - time.Second), false},
		{"other body", good, "rahasia", `{"leads":[1]}`, now, false},
		{"other secret", good, "lain", string(body), now, false},
		{"time changed", "t=1798000001" + good[len("t=1798000000"):], "rahasia", string(body), now, false},
		{"no time", good[len("t=1798000000,"):], "rahasia", string(body), now, false},
		{"no signature", "t=1798000000", "rahasia", string(body), now, false},
		{"not hex", "t=1798000000,v1=zz", "rahasia", string(body), now, false},
		{"empty", "", "rahasia", string(body), now, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := VerifySignature(tt.header, tt.secret, []byte(tt.body), tt.now)
			if tt.ok {
				assert.NoError(t, err)
			} else {
				assert.ErrorIs(t, err, domain.ErrBadSignature)
			}
		})
	}
}
