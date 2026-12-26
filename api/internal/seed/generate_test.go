package seed

import (
	"math"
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

// "Coba demo" opens the last 90 days, and the overview has to name a difference there. By
// the rules in web/src/features/insights/rules.ts the waiting time is one, on every day of
// the week the demo is made and also when it is a month old.
func TestDemoHasSomethingThatStandsOut(t *testing.T) {
	const leads = 20_000 // what make demo gives Renovasi Rapi
	for later := range 7 {
		until := until.AddDate(0, 0, later)
		g := newGenerator(profiles[0], 1, until, jakarta)
		all := make([]Lead, leads)
		for i := range all {
			all[i] = g.next()
		}
		for _, age := range []int{0, 30} {
			from := until.AddDate(0, 0, age-90)
			var quickWon, quickAll, slowWon, slowAll float64
			for _, lead := range all {
				first := lead.State.FirstContactedAt
				if first == nil || lead.CreatedAt.Before(from) {
					continue
				}
				won := 0.0
				if lead.State.Stage == domain.StageWon {
					won = 1
				}
				if first.Sub(lead.CreatedAt) < time.Hour {
					quickWon, quickAll = quickWon+won, quickAll+1
				} else {
					slowWon, slowAll = slowWon+won, slowAll+1
				}
			}
			alike := (quickWon + slowWon) / (quickAll + slowAll)
			standardError := math.Sqrt(alike * (1 - alike) * (1/quickAll + 1/slowAll))
			gap := quickWon/quickAll - slowWon/slowAll
			day := until.Format(time.DateOnly)
			assert.Greater(t, min(quickAll, slowAll), 50.0, "%s, %d days old", day, age)
			assert.Greater(t, gap, 3*standardError, "%s, %d days old", day, age)
			assert.Greater(t, gap, 0.2*slowWon/slowAll, "%s, %d days old", day, age)
		}
	}
}
