package service

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/ingest"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

const insertBatch = 1000

// The values the check on lead_events.actor_kind allows.
const (
	byUser   = "user"
	byAPIKey = "api_key"
	byImport = "import"
)

// origin is who or what caused an event.
type origin struct {
	kind string
	id   uuid.UUID
}

// intake turns drafts into rows for one organization.
type intake struct {
	org         domain.OrgID
	storePhones bool
	sources     directory[domain.SourceID]
	partners    directory[domain.PartnerID]
	secret      auth.DataSecret
	newID       func() uuid.UUID
	from        origin
}

// directory finds sources or partners by name. Upper and lower case are the same, and so
// are names that only differ in what nobody can see: spaces, and characters without a
// width. A name that is written exactly like this one goes first. If several look like
// it and none is written like it, there is no telling which one is meant.
type directory[ID comparable] struct {
	exact map[string]ID
	alike map[string][]ID
}

func newDirectory[ID comparable]() directory[ID] {
	return directory[ID]{exact: map[string]ID{}, alike: map[string][]ID{}}
}

func (d directory[ID]) add(name string, id ID) {
	d.exact[strings.ToLower(name)] = id
	key := strings.ToLower(ingest.PlainName(name))
	d.alike[key] = append(d.alike[key], id)
}

func (d directory[ID]) find(name string) (id ID, ok bool) {
	if id, ok = d.exact[strings.ToLower(name)]; ok {
		return id, true
	}
	key := strings.ToLower(ingest.PlainName(name))
	if alike := d.alike[key]; key != "" && len(alike) == 1 {
		return alike[0], true
	}
	return id, false
}

type newLead struct {
	row    queries.InsertLeadsParams
	events []queries.InsertLeadEventsParams
}

func openIntake(ctx context.Context, q *queries.Queries, org domain.OrgID, from origin, secret auth.DataSecret, newID func() uuid.UUID) (*intake, error) {
	in := &intake{
		org: org, from: from, secret: secret, newID: newID,
		sources: newDirectory[domain.SourceID](), partners: newDirectory[domain.PartnerID](),
	}
	settings, err := q.GetOrganization(ctx, org)
	if err != nil {
		return nil, fmt.Errorf("get organization: %w", err)
	}
	in.storePhones = settings.StoreContactPhones

	sources, err := q.ListSources(ctx, org)
	if err != nil {
		return nil, fmt.Errorf("list sources: %w", err)
	}
	for _, s := range sources {
		in.sources.add(s.Name, s.ID)
	}
	partners, err := q.ListPartners(ctx, org)
	if err != nil {
		return nil, fmt.Errorf("list partners: %w", err)
	}
	for _, p := range partners {
		in.partners.add(p.Name, p.ID)
	}
	return in, nil
}

// fromDraft looks up the names in a draft and builds its rows. The lead is only
// usable if nothing was wrong.
func (in *intake) fromDraft(d domain.LeadDraft, now time.Time) (newLead, []domain.FieldError) {
	wrong := d.Clean(now)
	source, ok := in.sources.find(d.Source)
	if !ok && d.Source != "" {
		wrong = append(wrong, domain.FieldError{Field: "source", Code: "unknown_source", Message: "is not the name of a source"})
	}
	var partner *domain.PartnerID
	if d.Partner != "" {
		id, ok := in.partners.find(d.Partner)
		if !ok {
			wrong = append(wrong, domain.FieldError{Field: "partner", Code: "unknown_partner", Message: "is not the name of a partner"})
		}
		partner = &id
	}
	if len(wrong) > 0 {
		return newLead{}, wrong
	}
	lead, err := in.build(d, source, partner)
	if err != nil {
		return newLead{}, []domain.FieldError{{Field: "stage", Code: "stage_not_allowed", Message: err.Error()}}
	}
	return lead, nil
}

// build replays the draft's stages, so the columns on the lead come from the
// same events that are stored.
func (in *intake) build(d domain.LeadDraft, source domain.SourceID, partner *domain.PartnerID) (newLead, error) {
	id := domain.LeadID(in.newID())
	event := func(from *domain.Stage, to domain.Stage, at time.Time) queries.InsertLeadEventsParams {
		return queries.InsertLeadEventsParams{
			OrgID: in.org, LeadID: id, StageFrom: from, StageTo: to, OccurredAt: at,
			ActorKind: in.from.kind, ActorID: in.from.id, Meta: []byte("{}"),
		}
	}
	state := domain.LeadState{Stage: domain.StageNew}
	events := []queries.InsertLeadEventsParams{event(nil, domain.StageNew, d.CreatedAt)}
	for _, step := range d.Later {
		from := state.Stage
		var err error
		if state, err = state.Move(step.Stage, step.At); err != nil {
			return newLead{}, err
		}
		events = append(events, event(&from, step.Stage, step.At))
	}
	if state.Stage == domain.StageLost {
		last := &events[len(events)-1]
		last.LostReason, last.LostReasonText = d.Lost.Columns()
	}

	row := queries.InsertLeadsParams{
		OrgID: in.org, ID: id, SourceID: source, PartnerID: partner, ContactName: d.ContactName, ValueIdr: d.ValueIDR,
		CurrentStage: state.Stage, CreatedAt: d.CreatedAt, FirstContactedAt: state.FirstContactedAt, ClosedAt: state.ClosedAt,
	}
	if d.ExternalID != "" {
		row.ExternalID = &d.ExternalID
	}
	row.ContactPhone, row.ContactPhoneHash = phoneColumns(in.secret, in.org, d.Phone, in.storePhones)
	return newLead{row: row, events: events}, nil
}

// phoneColumns has the number itself only if the organization keeps it.
func phoneColumns(secret auth.DataSecret, org domain.OrgID, phone string, store bool) (number *string, hash []byte) {
	if phone == "" {
		return nil, nil
	}
	if store {
		number = &phone
	}
	return number, secret.PhoneHash(org, phone)
}

// insertLeads writes the leads with their events and reports which ones are
// new. The others have an external_id that was already there. Call it inside a
// transaction.
//
// Leads go in by external_id. A lead waits for any open transaction that adds
// the same one, so two batches in different orders would wait for each other.
func insertLeads(ctx context.Context, q *queries.Queries, leads []newLead) ([]bool, error) {
	order := make([]int, len(leads))
	for i := range order {
		order[i] = i
	}
	externalID := func(i int) string {
		if id := leads[i].row.ExternalID; id != nil {
			return *id
		}
		return ""
	}
	// Stable, so the first of two leads with the same ID is the one that stays.
	slices.SortStableFunc(order, func(a, b int) int { return strings.Compare(externalID(a), externalID(b)) })

	created := make([]bool, len(leads))
	for chunk := range slices.Chunk(order, insertBatch) {
		rows := make([]queries.InsertLeadsParams, len(chunk))
		for i, position := range chunk {
			rows[i] = leads[position].row
		}
		var events []queries.InsertLeadEventsParams
		var failed error
		q.InsertLeads(ctx, rows).QueryRow(func(i int, _ domain.LeadID, err error) {
			switch {
			case err == nil:
				created[chunk[i]] = true
				events = append(events, leads[chunk[i]].events...)
			case !errors.Is(err, pgx.ErrNoRows) && failed == nil:
				failed = err
			}
		})
		if failed != nil {
			return nil, fmt.Errorf("insert leads: %w", failed)
		}
		if _, err := q.InsertLeadEvents(ctx, events); err != nil {
			return nil, fmt.Errorf("insert lead events: %w", err)
		}
	}
	return created, nil
}
