// Package places limits how much happens at once.
package places

import (
	"sync"

	"github.com/alterbeken/corong/api/internal/domain"
)

// Places are shared by all organizations. Whoever is slow keeps a place for
// long, so one organization gets at most half of them.
type Places struct {
	total int

	mu    sync.Mutex
	taken map[domain.OrgID]int
	sum   int
}

func New(total int) *Places {
	return &Places{total: total, taken: map[domain.OrgID]int{}}
}

// Take returns false when nothing is free. Otherwise leave has to be called,
// once.
func (p *Places) Take(org domain.OrgID) (leave func(), ok bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.sum >= p.total || p.taken[org] >= max(1, p.total/2) {
		return nil, false
	}
	p.sum++
	p.taken[org]++
	return func() {
		p.mu.Lock()
		defer p.mu.Unlock()
		p.sum--
		p.taken[org]--
		if p.taken[org] == 0 {
			delete(p.taken, org)
		}
	}, true
}
