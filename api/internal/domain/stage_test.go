package domain

import (
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStageMoves(t *testing.T) {
	allowed := map[Stage][]Stage{
		StageNew:       {StageContacted, StageQualified, StageProposal, StageWon, StageLost},
		StageContacted: {StageQualified, StageProposal, StageWon, StageLost},
		StageQualified: {StageProposal, StageWon, StageLost},
		StageProposal:  {StageWon, StageLost},
		StageWon:       nil,
		StageLost:      nil,
		"made up":      nil,
		"":             nil,
	}
	targets := append(slices.Clone(stageOrder), "made up", "")
	for from, next := range allowed {
		for _, to := range targets {
			t.Run(string(from)+" to "+string(to), func(t *testing.T) {
				assert.Equal(t, slices.Contains(next, to), from.CanMoveTo(to))
			})
		}
	}
}

func TestLeadStateMove(t *testing.T) {
	first := time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)
	second := first.Add(48 * time.Hour)
	type step struct {
		to Stage
		at time.Time
	}
	tests := []struct {
		name  string
		steps []step
		want  LeadState
	}{
		{"contacted", []step{{StageContacted, first}}, LeadState{StageContacted, &first, nil}},
		{"skipping ahead counts as contact", []step{{StageProposal, first}}, LeadState{StageProposal, &first, nil}},
		{"won keeps the first contact", []step{{StageContacted, first}, {StageWon, second}}, LeadState{StageWon, &first, &second}},
		{"won directly", []step{{StageWon, first}}, LeadState{StageWon, &first, &first}},
		{"lost without contact", []step{{StageLost, first}}, LeadState{StageLost, nil, &first}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			state := LeadState{Stage: StageNew}
			for _, s := range tt.steps {
				var err error
				state, err = state.Move(s.to, s.at)
				require.NoError(t, err)
			}
			assert.Equal(t, tt.want, state)
		})
	}

	t.Run("a refused move changes nothing", func(t *testing.T) {
		won := LeadState{Stage: StageWon, FirstContactedAt: &first, ClosedAt: &first}
		got, err := won.Move(StageLost, second)
		assert.ErrorIs(t, err, ErrStageNotAllowed)
		assert.Equal(t, won, got)
	})
}
