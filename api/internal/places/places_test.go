package places

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
)

func TestPlaces(t *testing.T) {
	renovasi, biliar, klinik := domain.OrgID(uuid.New()), domain.OrgID(uuid.New()), domain.OrgID(uuid.New())
	p := New(5)
	take := func(org domain.OrgID) func() {
		t.Helper()
		leave, ok := p.Take(org)
		require.True(t, ok)
		return leave
	}
	refused := func(org domain.OrgID) {
		t.Helper()
		_, ok := p.Take(org)
		assert.False(t, ok)
	}

	first := take(renovasi)
	take(renovasi)
	refused(renovasi)
	second := take(biliar)
	take(biliar)
	take(klinik)
	refused(klinik)

	first()
	take(renovasi)
	second()
	take(klinik)
	refused(biliar)
	assert.Len(t, p.taken, 3)
}

func TestPlacesAreForgotten(t *testing.T) {
	org := domain.OrgID(uuid.New())
	p := New(1)
	leave, ok := p.Take(org)
	require.True(t, ok, "half of one place is still one")
	leave()
	assert.Empty(t, p.taken)
	assert.Zero(t, p.sum)
}
