package domain

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPatch(t *testing.T) {
	old, value := int64(1_275_000), int64(0)
	for _, tt := range []struct {
		name, body string
		want       Patch[int64]
		after      *int64
	}{
		{"left out", `{}`, Patch[int64]{}, &old},
		{"null", `{"value_idr": null}`, Patch[int64]{Set: true}, nil},
		{"zero is a value", `{"value_idr": 0}`, Patch[int64]{Set: true, Value: &value}, &value},
	} {
		t.Run(tt.name, func(t *testing.T) {
			var body struct {
				Value Patch[int64] `json:"value_idr"`
			}
			require.NoError(t, json.Unmarshal([]byte(tt.body), &body))
			assert.Equal(t, tt.want, body.Value)
			assert.Equal(t, tt.after, body.Value.Or(&old))
		})
	}

	var body struct {
		Value Patch[int64] `json:"value_idr"`
	}
	assert.Error(t, json.Unmarshal([]byte(`{"value_idr": "satu juta"}`), &body))
}
