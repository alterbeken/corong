package service

import (
	"sync"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
)

func newOwner() domain.Actor {
	return domain.Actor{OrgID: domain.OrgID(uuid.New()), Role: domain.RoleOwner}
}

func TestUploadPlacesOfOneOrganization(t *testing.T) {
	for places, own := range map[int]int{1: 1, 2: 1, 3: 1, 8: 4, 9: 4} {
		s := NewImports(ImportsConfig{MaxRunning: 1, MaxUploads: places})
		sari, budi := newOwner(), newOwner()
		var last func()
		for range own {
			done, err := s.StartUpload(sari)
			require.NoError(t, err, "%d places", places)
			last = done
		}
		_, err := s.StartUpload(sari)
		require.ErrorIs(t, err, domain.ErrTooManyImports, "%d places", places)

		if places > 1 {
			done, err := s.StartUpload(budi)
			require.NoError(t, err, "%d places leave one for others", places)
			done()
		}
		last()
		_, err = s.StartUpload(sari)
		assert.NoError(t, err, "%d places, one is free again", places)
	}
}

func TestViewersTakeNoUploadPlace(t *testing.T) {
	s := NewImports(ImportsConfig{MaxRunning: 1, MaxUploads: 1})
	owner := newOwner()
	viewer := owner
	viewer.Role = domain.RoleViewer
	_, err := s.StartUpload(viewer)
	require.ErrorIs(t, err, domain.ErrForbidden)
	_, err = s.StartUpload(owner)
	assert.NoError(t, err)
}

func TestUploadPlacesAtOnce(t *testing.T) {
	const places = 5
	s := NewImports(ImportsConfig{MaxRunning: 1, MaxUploads: places})
	owners := []domain.Actor{newOwner(), newOwner(), newOwner(), newOwner()}
	var taken, tooMany atomic.Int32
	var wg sync.WaitGroup
	for i := range 400 {
		wg.Go(func() {
			done, err := s.StartUpload(owners[i%len(owners)])
			if err != nil {
				return
			}
			if taken.Add(1) > places {
				tooMany.Add(1)
			}
			taken.Add(-1)
			done()
		})
	}
	wg.Wait()
	assert.Zero(t, tooMany.Load())
	done, err := s.StartUpload(owners[0])
	require.NoError(t, err, "every place was given back")
	done()
}
