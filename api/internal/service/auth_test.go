package service

import (
	"context"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
)

func TestHashingAtOnce(t *testing.T) {
	const most = 3
	s := NewAuth(AuthConfig{MaxHashes: most, HashWait: time.Minute})
	var running, highest atomic.Int32
	var wg sync.WaitGroup
	for range 30 {
		wg.Go(func() {
			done, err := s.startHashing(t.Context())
			if !assert.NoError(t, err) {
				return
			}
			defer done()
			now := running.Add(1)
			for before := highest.Load(); now > before && !highest.CompareAndSwap(before, now); before = highest.Load() {
			}
			time.Sleep(5 * time.Millisecond)
			running.Add(-1)
		})
	}
	wg.Wait()
	assert.EqualValues(t, most, highest.Load())
	assert.Empty(t, s.hashing, "every place is free again")
}

func TestRegisterDoesNotWaitForever(t *testing.T) {
	s := NewAuth(AuthConfig{MaxHashes: 1, HashWait: 20 * time.Millisecond})
	done, err := s.startHashing(t.Context())
	require.NoError(t, err)
	registration := Registration{Email: "sari@renovasirapi.id", Password: strings.Repeat("kopi ", 3)}

	// There is no database behind s, so it cannot have got further than this.
	_, err = s.Register(t.Context(), registration)
	require.ErrorIs(t, err, domain.ErrTooManySignIns)

	s.HashWait = time.Minute
	gone, leave := context.WithCancel(t.Context())
	leave()
	_, err = s.Register(gone, registration)
	require.ErrorIs(t, err, domain.ErrTooManySignIns, "whoever left does not keep waiting")

	done()
	match, err := s.verifyPassword(t.Context(), s.decoyHash, "bukan ini sandinya")
	require.NoError(t, err)
	assert.False(t, match)
}
