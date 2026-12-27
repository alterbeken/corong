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

// group is what the report by source and the one of waiting times know about some leads.
type group struct{ leads, won, lost float64 }

func (g *group) add(lead Lead) {
	g.leads++
	switch lead.State.Stage {
	case domain.StageWon:
		g.won++
	case domain.StageLost:
		g.lost++
	}
}

func (g group) without(part group) group {
	return group{g.leads - part.leads, g.won - part.won, g.lost - part.lost}
}

func (g group) winRate() float64 { return g.won / g.leads }

func (g group) mostlyOpen() bool { return 2*(g.leads-g.won-g.lost) > g.leads }

// standsOut has the rules of web/src/features/insights/rules.ts. Their reasons are in
// docs/analytics.md.
func standsOut(g, rest group) bool {
	alike := (g.won + rest.won) / (g.leads + rest.leads)
	for _, one := range []group{g, rest} {
		if one.leads < 50 || one.mostlyOpen() || one.leads*min(alike, 1-alike) < 5 {
			return false
		}
	}
	gap := math.Abs(g.winRate() - rest.winRate())
	standardError := math.Sqrt(alike * (1 - alike) * (1/g.leads + 1/rest.leads))
	return gap >= 3*standardError && gap >= 0.2*rest.winRate()
}

// demoQuarter is the one "Coba demo" opens: the newest that ended more than 30 days ago. It
// returns its first day and the first day after it.
func demoQuarter(today time.Time) (from, next time.Time) {
	year, month, _ := today.Date()
	next = time.Date(year, month-(month-1)%3, 1, 0, 0, 0, 0, today.Location())
	if !today.After(next.AddDate(0, 0, 29)) {
		next = next.AddDate(0, -3, 0)
	}
	return next.AddDate(0, -3, 0), next
}

// The overview has to name a difference in the quarter "Coba demo" opens, on every day of a
// year, also when the data is a month old. Most of these days are the first or the last one on
// which a quarter is opened, by "Coba demo" or as the usual one.
func TestDemoQuarterHasSomethingThatStandsOut(t *testing.T) {
	const leads = 20_000 // what make demo gives Renovasi Rapi
	for _, day := range []struct{ today, from string }{
		{"2026-12-31", "2026-07-01"},
		{"2027-01-01", "2026-07-01"},
		{"2027-01-14", "2026-07-01"},
		{"2027-01-15", "2026-07-01"},
		{"2027-01-30", "2026-07-01"},
		{"2027-01-31", "2026-10-01"},
		{"2027-03-31", "2026-10-01"},
		{"2027-04-30", "2026-10-01"},
		{"2027-05-01", "2027-01-01"},
		{"2027-07-30", "2027-01-01"},
		{"2027-07-31", "2027-04-01"},
		{"2027-10-30", "2027-04-01"},
		{"2027-10-31", "2027-07-01"},
		{"2028-02-29", "2027-10-01"},
		{"2028-05-01", "2028-01-01"},
	} {
		t.Run(day.today, func(t *testing.T) {
			t.Parallel()
			today, err := time.ParseInLocation(time.DateOnly, day.today, jakarta)
			require.NoError(t, err)
			from, next := demoQuarter(today)
			require.Equal(t, day.from, from.Format(time.DateOnly))

			for _, age := range []int{0, 30} {
				until := today.AddDate(0, 0, -age)
				require.False(t, until.Before(next), "the quarter has to be complete, %d days old", age)
				g := newGenerator(profiles[0], 1, until, jakarta)
				var all, ads, quick, slow group
				before := 0
				for range leads {
					lead := g.next()
					if lead.CreatedAt.Before(from) && !lead.CreatedAt.Before(from.AddDate(0, 0, -92)) {
						before++
					}
					if lead.CreatedAt.Before(from) || !lead.CreatedAt.Before(next) {
						continue
					}
					all.add(lead)
					if g.profile.sources[lead.Source].kind == "ads" {
						ads.add(lead)
					}
					if first := lead.State.FirstContactedAt; first == nil {
						continue
					} else if first.Sub(lead.CreatedAt) < time.Hour {
						quick.add(lead)
					} else {
						slow.add(lead)
					}
				}
				rest := all.without(ads)
				assert.True(t, standsOut(ads, rest), "ads %+v, others %+v, %d days old", ads, rest, age)
				assert.Less(t, ads.winRate(), rest.winRate(), "%d days old", age)
				assert.True(t, standsOut(quick, slow), "quick %+v, slow %+v, %d days old", quick, slow, age)
				assert.Greater(t, quick.winRate(), slow.winRate(), "%d days old", age)
				assert.False(t, all.mostlyOpen(), "%+v cannot be compared, %d days old", all, age)
				assert.Greater(t, before, 1_000, "nothing to compare with, %d days old", age)
			}
		})
	}
}

// A demo of a business where nobody looks after the leads would say more about the demo than
// about the app.
func TestTheDemoIsWellKept(t *testing.T) {
	for i, p := range profiles {
		t.Run(p.name, func(t *testing.T) {
			leads := generate(p, 1, []int{20_000, 30_000}[i])
			today := domain.Day(until, jakarta)
			reasons := map[domain.LostReason]int{}
			var waiting, waitingLong, open, planned, overdue, dueToday, notes int
			var longest time.Duration
			for _, lead := range leads {
				age := until.Sub(lead.CreatedAt)
				closed := lead.State.ClosedAt != nil
				if !closed {
					open++
				}
				if lead.State.Stage == domain.StageNew {
					waiting++
					longest = max(longest, age)
					if age > 14*24*time.Hour {
						waitingLong++
					}
				}
				if lead.State.Stage == domain.StageLost {
					reasons[lead.Lost.Reason]++
				} else {
					require.Zero(t, lead.Lost)
				}
				require.Empty(t, lead.Lost.Clean())
				if len(lead.Steps) == 1 {
					require.NotEqual(t, domain.LostReason("no_reply"), lead.Lost.Reason, "nobody called")
				}
				if day := lead.FollowUpOn; day != nil {
					require.False(t, closed, "nobody has to call a lead that is over")
					planned++
					if day.Before(today) {
						overdue++
					} else if day.Equal(today) {
						dueToday++
					}
				}
				if lead.Note != "" {
					notes++
					require.False(t, lead.NotedAt.Before(lead.CreatedAt))
					require.True(t, lead.NotedAt.Before(until))
				}
			}
			t.Logf("open %d, new %d, of these older than 14 days %d, longest %.0f days", open, waiting, waitingLong, longest.Hours()/24)
			t.Logf("follow-up dates %d, overdue %d, today %d, notes %d, reasons %v", planned, overdue, dueToday, notes, reasons)
			assert.Less(t, waitingLong, 10)
			assert.Less(t, longest, 41*24*time.Hour)
			assert.Positive(t, waiting)
			assert.Positive(t, overdue)
			assert.Positive(t, dueToday)
			assert.Greater(t, planned, overdue+dueToday)
			assert.Zero(t, reasons[""], "every lost lead says why")
			assert.Len(t, reasons, 6)
		})
	}
}
