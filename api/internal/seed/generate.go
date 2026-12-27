package seed

import (
	"encoding/binary"
	"fmt"
	"math"
	"math/rand/v2"
	"sort"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
)

const (
	historyDays = 548 // 18 months
	// Growth over the whole history: the last day is this much busier.
	growth = 0.35
	// One lead in this many comes from someone who asked before.
	repeatContact = 12
)

// Lead is one made-up lead. The state is worked out from the events by the same
// rules the API uses.
type Lead struct {
	ID              domain.LeadID
	ExternalID      string
	Source, Partner int
	ContactName     string
	Phone           string
	Value           int64
	CreatedAt       time.Time
	Steps           []domain.StageTime
	State           domain.LeadState
	Lost            domain.Lost
	// FollowUpOn is the start of a day in UTC, nil without a date.
	FollowUpOn *time.Time
	Note       string
	NotedAt    time.Time
}

type generator struct {
	profile
	rng *rand.Rand
	// For what was added later. With numbers of its own it cannot change who wins, and so
	// not what stands out either.
	extra    *rand.Rand
	until    time.Time
	loc      *time.Location
	days     []float64
	hours    []float64
	sources  []float64
	boosted  []float64
	partners []float64
	made     int
	recent   []contact
}

type contact struct{ name, phone string }

// newGenerator needs until to be the start of a day in loc. That day itself has
// no leads yet.
func newGenerator(p profile, seed uint64, until time.Time, loc *time.Location) *generator {
	g := &generator{profile: p, rng: rand.New(rand.NewPCG(seed, uint64(len(p.slug)))), until: until, loc: loc} //nolint:gosec // made-up data, not secrets
	g.extra = rand.New(rand.NewPCG(seed, uint64(len(p.name))))                                                 //nolint:gosec // made-up data, not secrets
	for day := range historyDays {
		date := g.day(day)
		weight := p.weekday[date.Weekday()] * (1 + growth*float64(day)/historyDays)
		if g.inCampaign(day) {
			share := g.source(p.campaign.source).share
			weight *= 1 + share*(p.campaign.times-1)
		}
		g.days = append(g.days, weight)
	}
	g.hours = cumulative(p.hour[:])
	g.days = cumulative(g.days)
	var normal, boosted, partners []float64
	for _, s := range p.sources {
		normal = append(normal, s.share)
		if s.name == p.campaign.source {
			boosted = append(boosted, s.share*p.campaign.times)
		} else {
			boosted = append(boosted, s.share)
		}
	}
	for _, partner := range p.partners {
		partners = append(partners, partner.share)
	}
	g.sources, g.boosted, g.partners = cumulative(normal), cumulative(boosted), cumulative(partners)
	return g
}

func (g *generator) source(name string) source {
	for _, s := range g.profile.sources {
		if s.name == name {
			return s
		}
	}
	panic("seed: no source called " + name)
}

func (g *generator) day(n int) time.Time { return g.until.In(g.loc).AddDate(0, 0, n-historyDays) }

func (g *generator) inCampaign(day int) bool {
	start := historyDays - g.campaign.startsAgo
	return day >= start && day < start+g.campaign.days
}

func (g *generator) next() Lead {
	g.made++
	day := g.pick(g.days)
	created := g.day(day).Add(time.Duration(g.pick(g.hours))*time.Hour + time.Duration(g.rng.IntN(3600))*time.Second)
	sources := g.sources
	if g.inCampaign(day) {
		sources = g.boosted
	}
	who := g.contact()
	lead := Lead{
		ID: g.id(created), ExternalID: fmt.Sprintf("%s-%07d", g.idPrefix, g.made),
		Source: g.pick(sources), Partner: g.pick(g.partners), ContactName: who.name, Phone: who.phone,
		Value:     g.amount(),
		CreatedAt: created.UTC(),
	}
	lead.Steps = g.steps(lead)
	lead.State = domain.LeadState{Stage: domain.StageNew}
	for _, step := range lead.Steps {
		state, err := lead.State.Move(step.Stage, step.At)
		if err != nil {
			panic(fmt.Sprintf("seed: %s to %s: %v", lead.State.Stage, step.Stage, err))
		}
		lead.State = state
	}
	g.care(&lead)
	return lead
}

// care adds what a business that looks after its leads writes down: why one was lost, when to
// call again, and sometimes a note.
func (g *generator) care(lead *Lead) {
	last, contacted := lead.CreatedAt, lead.State.FirstContactedAt != nil
	if n := len(lead.Steps); n > 0 {
		last = lead.Steps[n-1].At
	}
	stage := lead.State.Stage
	if stage == domain.StageLost {
		lead.Lost = g.lostReason(lead.Steps)
	}
	if contacted && g.extra.Float64() < 0.12 {
		// Within a day after the last move, so it says something about it.
		noted := last.Add(time.Duration(g.extra.IntN(20*60)) * time.Minute)
		if noted.Before(g.until) {
			lead.Note, lead.NotedAt = g.notes[g.extra.IntN(len(g.notes))], noted
		}
	}
	if stage == domain.StageWon || stage == domain.StageLost {
		return
	}
	planned := 0.1
	if contacted {
		planned = 0.45
		// Whoever has been quiet for a while has a date, or was forgotten.
		if g.until.Sub(last) > 6*24*time.Hour {
			planned = 0.85
		}
	}
	if g.extra.Float64() >= planned {
		return
	}
	days := 1 + g.extra.IntN(14)
	if at := g.extra.Float64(); contacted && at < 0.05 {
		days = -1 - g.extra.IntN(4)
	} else if contacted && at < 0.12 {
		days = 0
	}
	day := domain.Day(g.until, g.loc).AddDate(0, 0, days)
	lead.FollowUpOn = &day
}

// lostReason depends on how far the lead got: nobody turns down a price they never heard.
func (g *generator) lostReason(steps []domain.StageTime) domain.Lost {
	weights := lostEarly
	switch {
	case len(steps) == 1:
		weights = lostUncontacted
	case steps[len(steps)-2].Stage == domain.StageProposal:
		weights = lostAfterOffer
	}
	sums := make([]float64, len(weights))
	for i, one := range weights {
		sums[i] = one.share
	}
	lost := domain.Lost{Reason: weights[pick(g.extra, cumulative(sums))].reason}
	if lost.Reason == domain.LostForOther && g.extra.Float64() < 0.8 {
		lost.Text = g.otherReasons[g.extra.IntN(len(g.otherReasons))]
	}
	return lost
}

// steps decides how the lead goes on. Whatever would happen after the end of the
// history has not happened yet, which is where open leads come from.
func (g *generator) steps(lead Lead) []domain.StageTime {
	source, partner := g.profile.sources[lead.Source], g.profile.partners[lead.Partner]
	wait := time.Duration(float64(g.firstReply) * partner.slow * math.Exp(g.rng.NormFloat64()*1.1))
	at := lead.CreatedAt
	var steps []domain.StageTime
	add := func(stage domain.Stage, gap time.Duration) {
		at = at.Add(gap).Truncate(time.Second)
		if at.Before(g.until) {
			steps = append(steps, domain.StageTime{Stage: stage, At: at})
		}
	}
	gap := func() time.Duration { return time.Duration(float64(g.stageGap) * g.rng.ExpFloat64()) }
	between := func(from, to float64) time.Duration {
		return time.Duration((from + (to-from)*g.extra.Float64()) * float64(24*time.Hour))
	}

	if g.rng.Float64() < 0.09 {
		// Nobody called in time, and somebody notices and gives up. A few are noticed late.
		// Drawn as before, so that the leads after this one stay the same.
		if g.rng.Float64() < 0.5 {
			gap()
		}
		if g.extra.Float64() < 0.05 {
			add(domain.StageLost, between(14, 40))
		} else {
			add(domain.StageLost, between(2, 13))
		}
		return steps
	}
	add(domain.StageContacted, wait)
	if g.rng.Float64() < g.baseWin*source.win*speedEffect(wait) {
		if g.rng.Float64() < 0.92 {
			add(domain.StageQualified, gap())
		}
		if g.rng.Float64() < 0.85 {
			add(domain.StageProposal, gap())
		}
		add(domain.StageWon, gap())
		return steps
	}
	if g.rng.Float64() < 0.5 {
		add(domain.StageQualified, gap())
		if g.rng.Float64() < 0.55 {
			add(domain.StageProposal, gap())
		}
	}
	if g.rng.Float64() < 0.8 {
		add(domain.StageLost, gap()+gap())
	} else {
		// It went quiet, and was given up at the end.
		add(domain.StageLost, between(10, 40))
	}
	return steps
}

func (g *generator) amount() int64 {
	value := g.value * math.Exp(g.rng.NormFloat64()*g.valueSpread)
	return max(1, int64(math.Round(value/float64(g.valueStep)))) * g.valueStep
}

// contact makes up a person. The phone number only ever ends up as a hash, so
// it does not matter that a number like it may exist.
func (g *generator) contact() contact {
	if len(g.recent) > 0 && g.rng.IntN(repeatContact) == 0 {
		return g.recent[g.rng.IntN(len(g.recent))]
	}
	who := contact{
		name:  firstNames[g.rng.IntN(len(firstNames))] + " " + lastNames[g.rng.IntN(len(lastNames))],
		phone: fmt.Sprintf("628%010d", g.rng.Int64N(10_000_000_000)),
	}
	if len(g.recent) < 500 {
		g.recent = append(g.recent, who)
	} else {
		g.recent[g.rng.IntN(len(g.recent))] = who
	}
	return who
}

// id is a UUIDv7 with the time of the lead, so the primary key is filled the way
// it would have been over 18 months.
func (g *generator) id(at time.Time) domain.LeadID {
	var id uuid.UUID
	binary.BigEndian.PutUint64(id[:8], uint64(at.UnixMilli())<<16|uint64(g.rng.UintN(1<<16))) //nolint:gosec // after 1970
	binary.BigEndian.PutUint64(id[8:], g.rng.Uint64())
	id[6] = id[6]&0x0f | 0x70
	id[8] = id[8]&0x3f | 0x80
	return domain.LeadID(id)
}

func (g *generator) pick(cumulated []float64) int { return pick(g.rng, cumulated) }

func pick(rng *rand.Rand, cumulated []float64) int {
	x := rng.Float64() * cumulated[len(cumulated)-1]
	return min(sort.Search(len(cumulated), func(i int) bool { return cumulated[i] > x }), len(cumulated)-1)
}

func cumulative(weights []float64) []float64 {
	sums := make([]float64, len(weights))
	total := 0.0
	for i, w := range weights {
		total += w
		sums[i] = total
	}
	return sums
}
