package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

const defaultPageSize = 50

type LeadsConfig struct {
	Store  *repo.Store
	Secret auth.DataSecret
	Now    func() time.Time
	NewID  func() uuid.UUID
	// MaxExportRows is how many leads one exported file may have.
	MaxExportRows int
}

type Leads struct{ LeadsConfig }

func NewLeads(cfg LeadsConfig) *Leads { return &Leads{cfg} }

// LeadFilter leaves out whatever is nil or empty. From and To are days in the
// organization's timezone, and both count.
type LeadFilter struct {
	Stage     *domain.Stage
	SourceID  *domain.SourceID
	PartnerID *domain.PartnerID
	// ImportID picks the leads that one import added.
	ImportID *domain.ImportID
	From, To *time.Time
	Search   string
	Order    LeadOrder
	Limit    int
	Cursor   string
}

type LeadOrder int

const (
	NewestFirst LeadOrder = iota
	OldestFirst
	// LongestWaitFirst goes by how long a lead has been in its stage. Leads that were won
	// or lost come after all others, because nobody waits for them.
	LongestWaitFirst
)

type LeadPage struct {
	Leads []queries.GetLeadRow
	// Next is empty on the last page.
	Next string
}

func (s *Leads) List(ctx context.Context, actor domain.Actor, f LeadFilter) (LeadPage, error) {
	if err := actor.Require(domain.PermLeadsRead); err != nil {
		return LeadPage{}, err
	}
	if f.Limit == 0 {
		f.Limit = defaultPageSize
	}
	params, err := s.listParams(actor, f)
	if err != nil {
		return LeadPage{}, err
	}
	// One row more than asked for tells whether there is another page.
	params.MaxRows = int32(f.Limit) + 1 //nolint:gosec // at most 100
	after, err := readCursor(f.Cursor)
	if err != nil {
		return LeadPage{}, err
	}

	rows, err := listLeads(ctx, s.Store.Queries, params, f.Order, after)
	if err != nil {
		return LeadPage{}, fmt.Errorf("list leads: %w", err)
	}
	var page LeadPage
	if len(rows) > f.Limit {
		rows = rows[:f.Limit]
		page.Next = cursor(positionOf(rows[f.Limit-1], f.Order))
	}
	for i := range rows {
		maskFor(actor, &rows[i].Lead)
	}
	page.Leads = rows
	return page, nil
}

// listParams checks the filter. It leaves out where the page starts and ends.
func (s *Leads) listParams(actor domain.Actor, f LeadFilter) (queries.ListLeadsNewestParams, error) {
	params := queries.ListLeadsNewestParams{
		OrgID: actor.OrgID, SourceID: (*uuid.UUID)(f.SourceID), PartnerID: (*uuid.UUID)(f.PartnerID),
		ImportID: (*uuid.UUID)(f.ImportID), FromDate: f.From, ToDate: f.To,
	}
	if f.From != nil && f.To != nil && f.To.Before(*f.From) {
		return params, domain.Invalid("to", "before_from", "must not be before from")
	}
	if f.Stage != nil {
		if !f.Stage.Valid() {
			return params, unknownStage()
		}
		params.Stage = (*string)(f.Stage)
	}
	if search := strings.TrimSpace(f.Search); search != "" {
		params.Search = &search
		// Someone who gets numbers masked could otherwise try out the rest.
		if phone, ok := domain.NormalizePhone(search); ok && actor.Role.Can(domain.PermPhonesRead) {
			params.PhoneHash = s.Secret.PhoneHash(actor.OrgID, phone)
		}
	}
	return params, nil
}

// listLeads reads one page, which starts after the given position.
func listLeads(ctx context.Context, q *queries.Queries, params queries.ListLeadsNewestParams, order LeadOrder, after position) ([]queries.GetLeadRow, error) {
	params.AfterCreatedAt, params.AfterID = after.at, after.id
	switch {
	case order == NewestFirst:
		rows, err := q.ListLeadsNewest(ctx, params)
		return leadRows(rows, func(r queries.ListLeadsNewestRow) queries.GetLeadRow { return queries.GetLeadRow(r) }), err
	// A new lead has been waiting since it came in, and for that there is an index.
	case order == OldestFirst || (params.Stage != nil && *params.Stage == string(domain.StageNew)):
		rows, err := q.ListLeadsOldest(ctx, queries.ListLeadsOldestParams(params))
		return leadRows(rows, func(r queries.ListLeadsOldestRow) queries.GetLeadRow { return queries.GetLeadRow(r) }), err
	}
	rows, err := q.ListLeadsWaiting(ctx, queries.ListLeadsWaitingParams{
		OrgID: params.OrgID, Stage: params.Stage, SourceID: params.SourceID, PartnerID: params.PartnerID, ImportID: params.ImportID,
		FromDate: params.FromDate, ToDate: params.ToDate, Search: params.Search, PhoneHash: params.PhoneHash,
		AfterClosed: after.closed, AfterCreatedAt: after.at, AfterID: after.id, MaxRows: params.MaxRows,
	})
	return leadRows(rows, func(r queries.ListLeadsWaitingRow) queries.GetLeadRow { return queries.GetLeadRow(r) }), err
}

func leadRows[Row any](rows []Row, convert func(Row) queries.GetLeadRow) []queries.GetLeadRow {
	leads := make([]queries.GetLeadRow, len(rows))
	for i, row := range rows {
		leads[i] = convert(row)
	}
	return leads
}

// position is where the last row shown stands in its list. It is empty for the first page.
type position struct {
	at *time.Time
	id *uuid.UUID
	// closed is only used by LongestWaitFirst, where the closed leads are a second part.
	closed bool
}

func positionOf(row queries.GetLeadRow, order LeadOrder) position {
	id := uuid.UUID(row.Lead.ID)
	if order == LongestWaitFirst {
		return position{&row.StageSince, &id, row.Lead.CurrentStage.Closed()}
	}
	return position{at: &row.Lead.CreatedAt, id: &id}
}

const closedMark = ".closed"

// Postgres keeps microseconds, so nothing is lost.
func cursor(last position) string {
	text := strconv.FormatInt(last.at.UnixMicro(), 10) + "." + last.id.String()
	if last.closed {
		text += closedMark
	}
	return base64.RawURLEncoding.EncodeToString([]byte(text))
}

func readCursor(text string) (position, error) {
	if text == "" {
		return position{}, nil
	}
	after, ok := parseCursor(text)
	if !ok {
		return position{}, domain.Invalid("cursor", "invalid", "is not a cursor from this list")
	}
	return after, nil
}

func parseCursor(text string) (position, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(text)
	if err != nil {
		return position{}, false
	}
	place, closed := strings.CutSuffix(string(raw), closedMark)
	stamp, rest, _ := strings.Cut(place, ".")
	micros, err := strconv.ParseInt(stamp, 10, 64)
	// Outside of these years Postgres refuses the value.
	at := time.UnixMicro(micros).UTC()
	if err != nil || at.Year() < 1 || at.Year() > 9999 {
		return position{}, false
	}
	id, err := uuid.Parse(rest)
	return position{&at, &id, closed}, err == nil
}

type LeadDetail struct {
	queries.GetLeadRow
	Events []LeadEvent
	// SamePhone counts the other leads with the same phone number.
	SamePhone int
}

type LeadEvent struct {
	queries.ListLeadEventsRow
	ValueIDR *int64
}

// eventMeta is what lead_events.meta holds.
type eventMeta struct {
	ValueIDR *int64 `json:"value_idr,omitempty"`
	// Value is there if the move changed the value, so that undoing it can bring the
	// old one back.
	Value *valueChange `json:"value,omitempty"`
}

type valueChange struct {
	From *int64 `json:"from"`
	To   *int64 `json:"to"`
}

func (s *Leads) Get(ctx context.Context, actor domain.Actor, id domain.LeadID) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsRead); err != nil {
		return LeadDetail{}, err
	}
	return leadDetail(ctx, s.Store.Queries, actor, id)
}

func leadDetail(ctx context.Context, q *queries.Queries, actor domain.Actor, id domain.LeadID) (LeadDetail, error) {
	row, err := q.GetLead(ctx, queries.GetLeadParams{OrgID: actor.OrgID, ID: id})
	if repo.IsNotFound(err) {
		return LeadDetail{}, domain.ErrNotFound
	}
	if err != nil {
		return LeadDetail{}, fmt.Errorf("get lead: %w", err)
	}
	detail := LeadDetail{GetLeadRow: row}
	if row.Lead.ContactPhoneHash != nil {
		others, err := q.CountOtherLeadsWithPhone(ctx, queries.CountOtherLeadsWithPhoneParams{
			OrgID: actor.OrgID, PhoneHash: row.Lead.ContactPhoneHash, ID: id,
		})
		if err != nil {
			return LeadDetail{}, fmt.Errorf("count leads with the same phone: %w", err)
		}
		detail.SamePhone = int(others)
	}
	events, err := q.ListLeadEvents(ctx, queries.ListLeadEventsParams{OrgID: actor.OrgID, LeadID: id})
	if err != nil {
		return LeadDetail{}, fmt.Errorf("list lead events: %w", err)
	}
	for _, event := range events {
		var meta eventMeta
		if err := json.Unmarshal(event.Meta, &meta); err != nil {
			return LeadDetail{}, fmt.Errorf("read event %d: %w", event.ID, err)
		}
		detail.Events = append(detail.Events, LeadEvent{ListLeadEventsRow: event, ValueIDR: meta.ValueIDR})
	}
	maskFor(actor, &detail.Lead)
	return detail, nil
}

// maskFor hides most of the phone number from roles that may not see it.
func maskFor(actor domain.Actor, lead *queries.Lead) {
	if lead.ContactPhone != nil && !actor.Role.Can(domain.PermPhonesRead) {
		masked := domain.MaskPhone(*lead.ContactPhone)
		lead.ContactPhone = &masked
	}
}

// ManualLead is a lead someone typed in. It picks its source and partner from a
// list, so it has their IDs and not their names.
type ManualLead struct {
	ContactName string
	Phone       string
	ExternalID  string
	SourceID    domain.SourceID
	PartnerID   *domain.PartnerID
	ValueIDR    *int64
	// CreatedAt is as typed, for domain.ParseMoment. Empty means now.
	CreatedAt string
}

func (s *Leads) Create(ctx context.Context, actor domain.Actor, m ManualLead) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsWrite); err != nil {
		return LeadDetail{}, err
	}
	now := s.Now()
	draft := domain.LeadDraft{
		ExternalID: m.ExternalID, ContactName: m.ContactName, Phone: m.Phone, ValueIDR: m.ValueIDR,
		// The database checks the ID. The name is only there to be complete.
		Source: m.SourceID.String(),
	}

	var detail LeadDetail
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		var err error
		if draft.CreatedAt, err = typedTime(ctx, q, actor.OrgID, "created_at", m.CreatedAt, now); err != nil {
			return err
		}
		if wrong := draft.Clean(now); len(wrong) > 0 {
			return &domain.ValidationError{Fields: wrong}
		}
		in, err := openIntake(ctx, q, actor.OrgID, origin{byUser, uuid.UUID(actor.UserID)}, s.Secret, s.NewID)
		if err != nil {
			return err
		}
		lead, err := in.build(draft, m.SourceID, m.PartnerID)
		if err != nil {
			return err
		}
		created, err := insertLeads(ctx, q, []newLead{lead})
		if err != nil {
			return err
		}
		if !created[0] {
			return domain.Invalid("external_id", "taken", "belongs to another lead")
		}
		detail, err = leadDetail(ctx, q, actor, lead.row.ID)
		return err
	})
	return detail, unknownReference(err)
}

// unknownReference translates what the database says about a source or partner
// that is not there, or belongs to another organization.
func unknownReference(err error) error {
	switch {
	case repo.Violates(err, "leads_source_fkey"):
		return domain.Invalid("source_id", "unknown_source", "is not a source of this organization")
	case repo.Violates(err, "leads_partner_fkey"):
		return domain.Invalid("partner_id", "unknown_partner", "is not a partner of this organization")
	}
	return err
}

// typedTime reads a time in the timezone of the organization. Without one it is
// now.
func typedTime(ctx context.Context, q *queries.Queries, org domain.OrgID, field, text string, now time.Time) (time.Time, error) {
	if text == "" {
		return now, nil
	}
	loc, err := locationOf(ctx, q, org)
	if err != nil {
		return time.Time{}, err
	}
	at, ok := domain.ParseMoment(text, loc)
	if !ok {
		return time.Time{}, domain.Invalid(field, "invalid_time", "must look like 2026-12-25T09:00")
	}
	return at, nil
}

func locationOf(ctx context.Context, q *queries.Queries, org domain.OrgID) (*time.Location, error) {
	settings, err := q.GetOrganization(ctx, org)
	if err != nil {
		return nil, fmt.Errorf("get organization: %w", err)
	}
	loc, err := time.LoadLocation(settings.Timezone)
	if err != nil {
		return nil, fmt.Errorf("load timezone: %w", err)
	}
	return loc, nil
}

// LeadMove is one step someone recorded.
type LeadMove struct {
	To domain.Stage
	// ValueIDR has to be set to win a lead, because what it has until then is an
	// estimate.
	ValueIDR domain.Patch[int64]
	// OccurredAt is as typed, for domain.ParseMoment. Empty means now.
	OccurredAt string
	// WasContacted has to be there for a lead that is lost straight from new.
	WasContacted *bool
}

// Move adds an event and updates the columns that repeat it, in one
// transaction. A new lead that was contacted before it was lost gets both events.
func (s *Leads) Move(ctx context.Context, actor domain.Actor, id domain.LeadID, m LeadMove) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsWrite); err != nil {
		return LeadDetail{}, err
	}
	if !m.To.Valid() {
		return LeadDetail{}, unknownStage()
	}

	var detail LeadDetail
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		lead, steps, err := lockLead(ctx, q, actor.OrgID, id)
		if err != nil {
			return err
		}
		// Before the time: for a lead someone else just moved, that is the real problem.
		if !lead.CurrentStage.CanMoveTo(m.To) {
			return domain.ErrStageNotAllowed
		}
		at, err := s.moveTime(ctx, q, actor.OrgID, m.OccurredAt, steps[len(steps)-1].OccurredAt)
		if err != nil {
			return err
		}
		stages := []domain.Stage{m.To}
		if lead.CurrentStage == domain.StageNew && m.To == domain.StageLost {
			if m.WasContacted == nil {
				return domain.Invalid("was_contacted", "required", "is required for a lead that is lost straight from new")
			}
			if *m.WasContacted {
				stages = []domain.Stage{domain.StageContacted, domain.StageLost}
			}
		}

		if m.To == domain.StageWon && !m.ValueIDR.Set {
			return domain.Invalid("value_idr", "required", "is required for a lead that is won, null if it is not known")
		}
		value := m.ValueIDR.Or(lead.ValueIdr)
		meta := eventMeta{ValueIDR: m.ValueIDR.Value}
		if !same(value, lead.ValueIdr) {
			meta.Value = &valueChange{From: lead.ValueIdr, To: value}
		}
		text, err := json.Marshal(meta)
		if err != nil {
			return fmt.Errorf("write event meta: %w", err)
		}

		state := domain.LeadState{Stage: lead.CurrentStage, FirstContactedAt: lead.FirstContactedAt, ClosedAt: lead.ClosedAt}
		events := make([]queries.InsertLeadEventsParams, len(stages))
		for i, to := range stages {
			from := state.Stage
			if state, err = state.Move(to, at); err != nil {
				return err
			}
			events[i] = queries.InsertLeadEventsParams{
				OrgID: actor.OrgID, LeadID: id, StageFrom: &from, StageTo: to, OccurredAt: at,
				ActorKind: byUser, ActorID: uuid.UUID(actor.UserID), Meta: []byte("{}"),
			}
		}
		events[len(events)-1].Meta = text
		if _, err = q.InsertLeadEvents(ctx, events); err != nil {
			return fmt.Errorf("insert lead event: %w", err)
		}
		if err := setState(ctx, q, actor.OrgID, id, state, value); err != nil {
			return err
		}
		detail, err = leadDetail(ctx, q, actor, id)
		return err
	})
	return detail, err
}

// moveTime is when a move after last happened.
func (s *Leads) moveTime(ctx context.Context, q *queries.Queries, org domain.OrgID, text string, last time.Time) (time.Time, error) {
	now := s.Now()
	// Another server's clock may have been slightly ahead of this one.
	if last.After(now) {
		now = last
	}
	at, err := typedTime(ctx, q, org, "occurred_at", text, now)
	if err != nil {
		return at, err
	}
	return domain.MoveTime(at, last, now)
}

// lockLead returns a lead with its events, oldest first. There is always at least
// the one with which it came in.
func lockLead(ctx context.Context, q *queries.Queries, org domain.OrgID, id domain.LeadID) (queries.Lead, []queries.ListLeadStepsRow, error) {
	lead, err := q.LockLead(ctx, queries.LockLeadParams{OrgID: org, ID: id})
	if repo.IsNotFound(err) {
		return lead, nil, domain.ErrNotFound
	}
	if err != nil {
		return lead, nil, fmt.Errorf("lock lead: %w", err)
	}
	steps, err := q.ListLeadSteps(ctx, queries.ListLeadStepsParams{OrgID: org, LeadID: id})
	if err != nil {
		return lead, nil, fmt.Errorf("list lead steps: %w", err)
	}
	if len(steps) == 0 {
		return lead, nil, fmt.Errorf("lead %s has no events", id)
	}
	return lead, steps, nil
}

func setState(ctx context.Context, q *queries.Queries, org domain.OrgID, id domain.LeadID, state domain.LeadState, value *int64) error {
	err := q.SetLeadState(ctx, queries.SetLeadStateParams{
		OrgID: org, ID: id, CurrentStage: state.Stage, FirstContactedAt: state.FirstContactedAt,
		ClosedAt: state.ClosedAt, ValueIdr: value,
	})
	if err != nil {
		return fmt.Errorf("set lead state: %w", err)
	}
	return nil
}

// Undo takes back the last move, as if it had not been made. The caller names the
// event, so two people who undo at once do not take back two moves.
func (s *Leads) Undo(ctx context.Context, actor domain.Actor, id domain.LeadID, event int64) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsWrite); err != nil {
		return LeadDetail{}, err
	}
	var detail LeadDetail
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		lead, steps, err := lockLead(ctx, q, actor.OrgID, id)
		if err != nil {
			return err
		}
		position := slices.IndexFunc(steps, func(step queries.ListLeadStepsRow) bool { return step.ID == event })
		switch {
		case position < 0:
			return domain.ErrNotFound
		case position == 0 || position != len(steps)-1:
			return domain.ErrNotLastMove
		}
		last := steps[position]
		state := domain.LeadState{Stage: domain.StageNew}
		for _, step := range steps[1:position] {
			if state, err = state.Move(step.StageTo, step.OccurredAt); err != nil {
				return fmt.Errorf("replay event %d: %w", step.ID, err)
			}
		}
		var meta eventMeta
		if err := json.Unmarshal(last.Meta, &meta); err != nil {
			return fmt.Errorf("read event %d: %w", last.ID, err)
		}
		value := lead.ValueIdr
		// A value that was corrected after the move stays.
		if meta.Value != nil && same(value, meta.Value.To) {
			value = meta.Value.From
		}

		err = q.DeleteLeadEvent(ctx, queries.DeleteLeadEventParams{OrgID: actor.OrgID, LeadID: id, ID: event})
		if err != nil {
			return fmt.Errorf("delete lead event: %w", err)
		}
		if err := setState(ctx, q, actor.OrgID, id, state, value); err != nil {
			return err
		}
		// The event is gone, so the log says what it was.
		undone := map[string]any{
			"from": last.StageTo, "to": state.Stage, "occurred_at": last.OccurredAt,
			"moved_by": map[string]any{"kind": last.ActorKind, "id": last.ActorID},
		}
		if !same(value, lead.ValueIdr) {
			undone["value_idr"] = valueChange{From: lead.ValueIdr, To: value}
		}
		if err := audit(ctx, q, actor, s.NewID(), s.Now(), "lead.move_undone", "lead", uuid.UUID(id), undone); err != nil {
			return err
		}
		detail, err = leadDetail(ctx, q, actor, id)
		return err
	})
	return detail, err
}

// LeadChange corrects a lead. Fields that are nil, empty or not set stay as they
// are.
type LeadChange struct {
	ContactName *string
	Phone       domain.Patch[string]
	SourceID    *domain.SourceID
	PartnerID   domain.Patch[domain.PartnerID]
	ValueIDR    domain.Patch[int64]
	// CreatedAt is as typed, for domain.ParseMoment.
	CreatedAt string
}

func (s *Leads) Update(ctx context.Context, actor domain.Actor, id domain.LeadID, c LeadChange) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsWrite); err != nil {
		return LeadDetail{}, err
	}
	now := s.Now()
	var detail LeadDetail
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		before, steps, err := lockLead(ctx, q, actor.OrgID, id)
		if err != nil {
			return err
		}
		after, err := s.changed(ctx, q, before, c, now)
		if err != nil {
			return err
		}
		if len(steps) > 1 && after.CreatedAt.After(steps[1].OccurredAt) {
			return domain.Invalid("created_at", "after_next", "must not be after the event that came next")
		}

		if changes := leadChanges(before, after); len(changes) > 0 {
			err = q.UpdateLead(ctx, queries.UpdateLeadParams{
				OrgID: actor.OrgID, ID: id, ContactName: after.ContactName, ContactPhone: after.ContactPhone,
				ContactPhoneHash: after.ContactPhoneHash, SourceID: after.SourceID, PartnerID: after.PartnerID,
				ValueIdr: after.ValueIdr, CreatedAt: after.CreatedAt,
			})
			if err != nil {
				return fmt.Errorf("update lead: %w", err)
			}
			err = q.SetLeadArrival(ctx, queries.SetLeadArrivalParams{OrgID: actor.OrgID, LeadID: id, OccurredAt: after.CreatedAt})
			if err != nil {
				return fmt.Errorf("set lead arrival: %w", err)
			}
			if err := audit(ctx, q, actor, s.NewID(), now, "lead.updated", "lead", uuid.UUID(id), changes); err != nil {
				return err
			}
		}
		detail, err = leadDetail(ctx, q, actor, id)
		return err
	})
	return detail, unknownReference(err)
}

// changed returns the lead with the change in it, checked by the same rules as a
// new one.
func (s *Leads) changed(ctx context.Context, q *queries.Queries, lead queries.Lead, c LeadChange, now time.Time) (queries.Lead, error) {
	if c.ContactName != nil {
		lead.ContactName = *c.ContactName
	}
	if c.SourceID != nil {
		lead.SourceID = *c.SourceID
	}
	lead.PartnerID = c.PartnerID.Or(lead.PartnerID)
	lead.ValueIdr = c.ValueIDR.Or(lead.ValueIdr)

	draft := domain.LeadDraft{ContactName: lead.ContactName, Source: lead.SourceID.String(), ValueIDR: lead.ValueIdr, CreatedAt: lead.CreatedAt}
	if c.Phone.Value != nil {
		draft.Phone = *c.Phone.Value
	}
	if c.CreatedAt != "" {
		var err error
		if draft.CreatedAt, err = typedTime(ctx, q, lead.OrgID, "created_at", c.CreatedAt, now); err != nil {
			return lead, err
		}
	}
	if wrong := draft.Clean(now); len(wrong) > 0 {
		return lead, &domain.ValidationError{Fields: wrong}
	}
	lead.ContactName = draft.ContactName
	if c.CreatedAt != "" {
		lead.CreatedAt = draft.CreatedAt
	}
	if c.Phone.Set {
		org, err := q.GetOrganization(ctx, lead.OrgID)
		if err != nil {
			return lead, fmt.Errorf("get organization: %w", err)
		}
		lead.ContactPhone, lead.ContactPhoneHash = phoneColumns(s.Secret, lead.OrgID, draft.Phone, org.StoreContactPhones)
	}
	return lead, nil
}

// leadChanges is what the audit log keeps of a change: the names of the fields, and
// what they were and are. Of the name and the phone number only that they changed.
func leadChanges(before, after queries.Lead) map[string]any {
	changes := map[string]any{}
	var fields []string
	if before.ContactName != after.ContactName {
		fields = append(fields, "contact_name")
	}
	if !same(before.ContactPhone, after.ContactPhone) || !bytes.Equal(before.ContactPhoneHash, after.ContactPhoneHash) {
		fields = append(fields, "contact_phone")
	}
	if before.SourceID != after.SourceID {
		fields = append(fields, "source_id")
		changes["source_id"] = map[string]string{"from": before.SourceID.String(), "to": after.SourceID.String()}
	}
	if !same(before.PartnerID, after.PartnerID) {
		fields = append(fields, "partner_id")
		changes["partner_id"] = map[string]*uuid.UUID{"from": (*uuid.UUID)(before.PartnerID), "to": (*uuid.UUID)(after.PartnerID)}
	}
	if !same(before.ValueIdr, after.ValueIdr) {
		fields = append(fields, "value_idr")
		changes["value_idr"] = valueChange{From: before.ValueIdr, To: after.ValueIdr}
	}
	if !before.CreatedAt.Equal(after.CreatedAt) {
		fields = append(fields, "created_at")
		changes["created_at"] = map[string]time.Time{"from": before.CreatedAt, "to": after.CreatedAt}
	}
	if len(fields) > 0 {
		changes["fields"] = fields
	}
	return changes
}

func same[T comparable](a, b *T) bool {
	return a == b || (a != nil && b != nil && *a == *b)
}

func (s *Leads) Delete(ctx context.Context, actor domain.Actor, id domain.LeadID) error {
	if err := actor.Require(domain.PermLeadsDelete); err != nil {
		return err
	}
	return s.Store.InTx(ctx, func(q *queries.Queries) error {
		lead, err := q.DeleteLead(ctx, queries.DeleteLeadParams{OrgID: actor.OrgID, ID: id})
		if repo.IsNotFound(err) {
			return domain.ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("delete lead: %w", err)
		}
		return audit(ctx, q, actor, s.NewID(), s.Now(), "lead.deleted", "lead", uuid.UUID(id),
			map[string]any{"stage": lead.CurrentStage, "created_at": lead.CreatedAt})
	})
}

func unknownStage() error {
	return domain.Invalid("stage", "unknown_stage", "must be new, contacted, qualified, proposal, won or lost")
}
