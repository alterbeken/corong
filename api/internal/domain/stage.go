package domain

import (
	"errors"
	"slices"
	"time"
)

type Stage string

const (
	StageNew       Stage = "new"
	StageContacted Stage = "contacted"
	StageQualified Stage = "qualified"
	StageProposal  Stage = "proposal"
	StageWon       Stage = "won"
	StageLost      Stage = "lost"
)

// In the order a lead goes through them. Won and lost both end it.
var stageOrder = []Stage{StageNew, StageContacted, StageQualified, StageProposal, StageWon, StageLost}

var (
	ErrStageNotAllowed = errors.New("the lead cannot move to this stage")
	ErrNotLastMove     = errors.New("only the last move of a lead can be undone")
)

func (s Stage) Valid() bool { return slices.Contains(stageOrder, s) }

func (s Stage) Closed() bool { return s == StageWon || s == StageLost }

// CanMoveTo allows skipping forward and losing a lead at any point. Nothing
// goes back, and nothing leaves won or lost. Undoing a move is not a move: its
// event goes away, so a stage never has two times.
func (s Stage) CanMoveTo(next Stage) bool {
	if !s.Valid() || !next.Valid() || s.Closed() {
		return false
	}
	return slices.Index(stageOrder, next) > slices.Index(stageOrder, s)
}

// LeadState is what the columns on leads repeat from the events. Every write
// gets it from Move, so there is one definition of what an event does to them.
type LeadState struct {
	Stage            Stage
	FirstContactedAt *time.Time
	ClosedAt         *time.Time
}

// Move applies one event. Skipping ahead counts as contact, because nobody
// qualifies or wins a lead without talking to them. Losing one does not.
func (s LeadState) Move(to Stage, at time.Time) (LeadState, error) {
	if !s.Stage.CanMoveTo(to) {
		return s, ErrStageNotAllowed
	}
	s.Stage = to
	if s.FirstContactedAt == nil && to != StageLost {
		s.FirstContactedAt = &at
	}
	if to.Closed() {
		s.ClosedAt = &at
	}
	return s, nil
}
