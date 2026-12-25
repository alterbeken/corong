package service

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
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
	From, To  *time.Time
	Search    string
	Oldest    bool
	Limit     int
	Cursor    string
}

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
	params.AfterCreatedAt, params.AfterID = after.at, after.id

	rows, err := listLeads(ctx, s.Store.Queries, params, f.Oldest)
	if err != nil {
		return LeadPage{}, fmt.Errorf("list leads: %w", err)
	}
	var page LeadPage
	if len(rows) > f.Limit {
		rows = rows[:f.Limit]
		last := rows[f.Limit-1].Lead
		page.Next = cursor(last.CreatedAt, uuid.UUID(last.ID))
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
		FromDate: f.From, ToDate: f.To,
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

func listLeads(ctx context.Context, q *queries.Queries, params queries.ListLeadsNewestParams, oldest bool) ([]queries.GetLeadRow, error) {
	if oldest {
		rows, err := q.ListLeadsOldest(ctx, queries.ListLeadsOldestParams(params))
		leads := make([]queries.GetLeadRow, len(rows))
		for i, row := range rows {
			leads[i] = queries.GetLeadRow(row)
		}
		return leads, err
	}
	rows, err := q.ListLeadsNewest(ctx, params)
	leads := make([]queries.GetLeadRow, len(rows))
	for i, row := range rows {
		leads[i] = queries.GetLeadRow(row)
	}
	return leads, err
}

// The cursor is the position of the last row shown. Postgres keeps
// microseconds, so nothing is lost.
func cursor(at time.Time, id uuid.UUID) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.FormatInt(at.UnixMicro(), 10) + "." + id.String()))
}

// position is empty for the first page.
type position struct {
	at *time.Time
	id *uuid.UUID
}

func readCursor(text string) (position, error) {
	if text == "" {
		return position{}, nil
	}
	at, id, ok := parseCursor(text)
	if !ok {
		return position{}, domain.Invalid("cursor", "invalid", "is not a cursor from this list")
	}
	return position{&at, &id}, nil
}

func parseCursor(text string) (time.Time, uuid.UUID, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(text)
	if err != nil {
		return time.Time{}, uuid.UUID{}, false
	}
	stamp, rest, _ := strings.Cut(string(raw), ".")
	micros, err := strconv.ParseInt(stamp, 10, 64)
	// Outside of these years Postgres refuses the value.
	at := time.UnixMicro(micros).UTC()
	if err != nil || at.Year() < 1 || at.Year() > 9999 {
		return time.Time{}, uuid.UUID{}, false
	}
	id, err := uuid.Parse(rest)
	return at, id, err == nil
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
}

func (s *Leads) Create(ctx context.Context, actor domain.Actor, m ManualLead) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsWrite); err != nil {
		return LeadDetail{}, err
	}
	now := s.Now()
	draft := domain.LeadDraft{
		ExternalID: m.ExternalID, ContactName: m.ContactName, Phone: m.Phone, ValueIDR: m.ValueIDR, CreatedAt: now,
		// The database checks the ID. The name is only there to be complete.
		Source: m.SourceID.String(),
	}
	if wrong := draft.Clean(now); len(wrong) > 0 {
		return LeadDetail{}, &domain.ValidationError{Fields: wrong}
	}

	var detail LeadDetail
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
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
	switch {
	case repo.Violates(err, "leads_source_fkey"):
		return LeadDetail{}, domain.Invalid("source_id", "unknown_source", "is not a source of this organization")
	case repo.Violates(err, "leads_partner_fkey"):
		return LeadDetail{}, domain.Invalid("partner_id", "unknown_partner", "is not a partner of this organization")
	}
	return detail, err
}

// Move adds an event and updates the columns that repeat it, in one
// transaction. A nil value leaves the lead's value as it is.
func (s *Leads) Move(ctx context.Context, actor domain.Actor, id domain.LeadID, to domain.Stage, value *int64) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsWrite); err != nil {
		return LeadDetail{}, err
	}
	if !to.Valid() {
		return LeadDetail{}, unknownStage()
	}
	meta, err := json.Marshal(eventMeta{ValueIDR: value})
	if err != nil {
		return LeadDetail{}, fmt.Errorf("write event meta: %w", err)
	}

	var detail LeadDetail
	err = s.Store.InTx(ctx, func(q *queries.Queries) error {
		lead, err := q.LockLead(ctx, queries.LockLeadParams{OrgID: actor.OrgID, ID: id})
		if repo.IsNotFound(err) {
			return domain.ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("lock lead: %w", err)
		}
		last, err := q.LastLeadEventAt(ctx, queries.LastLeadEventAtParams{OrgID: actor.OrgID, LeadID: id})
		if err != nil {
			return fmt.Errorf("get last lead event: %w", err)
		}
		// Another server's clock may have been slightly ahead of this one.
		at := s.Now()
		if last.After(at) {
			at = last
		}
		state, err := domain.LeadState{
			Stage: lead.CurrentStage, FirstContactedAt: lead.FirstContactedAt, ClosedAt: lead.ClosedAt,
		}.Move(to, at)
		if err != nil {
			return err
		}
		if value == nil {
			value = lead.ValueIdr
		}
		_, err = q.InsertLeadEvents(ctx, []queries.InsertLeadEventsParams{{
			OrgID: actor.OrgID, LeadID: id, StageFrom: &lead.CurrentStage, StageTo: to, OccurredAt: at,
			ActorKind: byUser, ActorID: uuid.UUID(actor.UserID), Meta: meta,
		}})
		if err != nil {
			return fmt.Errorf("insert lead event: %w", err)
		}
		err = q.SetLeadState(ctx, queries.SetLeadStateParams{
			OrgID: actor.OrgID, ID: id, CurrentStage: state.Stage, FirstContactedAt: state.FirstContactedAt,
			ClosedAt: state.ClosedAt, ValueIdr: value,
		})
		if err != nil {
			return fmt.Errorf("set lead state: %w", err)
		}
		detail, err = leadDetail(ctx, q, actor, id)
		return err
	})
	return detail, err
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
