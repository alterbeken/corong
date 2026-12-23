package seed

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/alterbeken/corong/api/internal/domain"
)

var (
	jakarta = time.FixedZone("WIB", 7*60*60)
	until   = time.Date(2026, 12, 1, 0, 0, 0, 0, jakarta)
)

func generate(p profile, seed uint64, n int) []Lead {
	g := newGenerator(p, seed, until, jakarta)
	leads := make([]Lead, n)
	for i := range leads {
		leads[i] = g.next()
	}
	return leads
}

func TestSameSeedSameLeads(t *testing.T) {
	assert.Equal(t, generate(profiles[0], 7, 500), generate(profiles[0], 7, 500))
	assert.NotEqual(t, generate(profiles[0], 7, 500), generate(profiles[0], 8, 500))
}

// The findings docs/seed-design.md promises have to be in the data.
func TestPlantedFindings(t *testing.T) {
	type tally struct{ won, all int }
	rate := func(c tally) float64 { return float64(c.won) / float64(c.all) }

	for _, p := range profiles {
		t.Run(p.name, func(t *testing.T) {
			leads := generate(p, 1, 30_000)
			bySource, byPartner := make([]tally, len(p.sources)), make([]tally, len(p.partners))
			var quick, slow tally
			campaign := 0
			for _, lead := range leads {
				require.False(t, lead.CreatedAt.After(until))
				require.True(t, lead.CreatedAt.After(until.AddDate(0, 0, -historyDays-1)))
				won := 0
				if lead.State.Stage == domain.StageWon {
					won = 1
				}
				bySource[lead.Source].won += won
				bySource[lead.Source].all++
				byPartner[lead.Partner].won += won
				byPartner[lead.Partner].all++
				if first := lead.State.FirstContactedAt; first != nil {
					wait := &slow
					if first.Sub(lead.CreatedAt) < time.Hour {
						wait = &quick
					}
					wait.won += won
					wait.all++
				}
				if ago := int(until.Sub(lead.CreatedAt).Hours() / 24); ago < p.campaign.startsAgo && ago >= p.campaign.startsAgo-p.campaign.days {
					campaign++
				}
			}
			for i, s := range p.sources {
				if s.kind == "ads" {
					assert.Less(t, rate(bySource[i]), 0.7*float64(quick.won+slow.won)/float64(len(leads)), "ads convert badly")
				}
			}
			for i, partner := range p.partners {
				if partner.slow > 2 {
					for j := range p.partners {
						if i != j {
							assert.Less(t, rate(byPartner[i]), rate(byPartner[j]), "%s is slow and loses more than %s", partner.name, p.partners[j].name)
						}
					}
				}
			}
			assert.Greater(t, rate(quick), 1.2*rate(slow), "quick answers win more")
			perDay := float64(len(leads)) / historyDays
			assert.Greater(t, float64(campaign)/float64(p.campaign.days), 1.5*perDay, "the campaign shows")
		})
	}
}
