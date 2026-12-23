package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/domain"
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
	sources     map[string]domain.SourceID
	partners    map[string]domain.PartnerID
	secret      auth.DataSecret
	newID       func() uuid.UUID
	from        origin
}

type newLead struct {
	row    queries.InsertLeadsParams
	events []queries.InsertLeadEventsParams
}

func openIntake(ctx context.Context, q *queries.Queries, org domain.OrgID, from origin, secret auth.DataSecret, newID func() uuid.UUID) (*intake, error) {
	in := &intake{
		org: org, from: from, secret: secret, newID: newID,
		sources: map[string]domain.SourceID{}, partners: map[string]domain.PartnerID{},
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
		in.sources[strings.ToLower(s.Name)] = s.ID
	}
	partners, err := q.ListPartners(ctx, org)
	if err != nil {
		return nil, fmt.Errorf("list partners: %w", err)
	}
	for _, p := range partners {
		in.partners[strings.ToLower(p.Name)] = p.ID
	}
	return in, nil
}

// fromDraft looks up the names in a draft and builds its rows. The lead is only
// usable if nothing was wrong.
func (in *intake) fromDraft(d domain.LeadDraft, now time.Time) (newLead, []domain.FieldError) {
	wrong := d.Clean(now)
	source, ok := in.sources[strings.ToLower(d.Source)]
	if !ok && d.Source != "" {
		wrong = append(wrong, domain.FieldError{Field: "source", Code: "unknown_source", Message: "is not the name of a source"})
	}
	var partner *domain.PartnerID
	if d.Partner != "" {
		id, ok := in.partners[strings.ToLower(d.Partner)]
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

	row := queries.InsertLeadsParams{
		OrgID: in.org, ID: id, SourceID: source, PartnerID: partner, ContactName: d.ContactName, ValueIdr: d.ValueIDR,
		CurrentStage: state.Stage, CreatedAt: d.CreatedAt, FirstContactedAt: state.FirstContactedAt, ClosedAt: state.ClosedAt,
	}
	if d.ExternalID != "" {
		row.ExternalID = &d.ExternalID
	}
	if d.Phone != "" {
		row.ContactPhoneHash = in.secret.PhoneHash(in.org, d.Phone)
		if in.storePhones {
			row.ContactPhone = &d.Phone
		}
	}
	return newLead{row: row, events: events}, nil
}

// insertLeads writes the leads with their events and reports which ones are
// new. The others have an external_id that was already there. Call it inside a
// transaction.
func insertLeads(ctx context.Context, q *queries.Queries, leads []newLead) ([]bool, error) {
	created := make([]bool, len(leads))
	for start := 0; start < len(leads); start += insertBatch {
		chunk := leads[start:min(start+insertBatch, len(leads))]
		rows := make([]queries.InsertLeadsParams, len(chunk))
		for i, lead := range chunk {
			rows[i] = lead.row
		}
		var events []queries.InsertLeadEventsParams
		var failed error
		q.InsertLeads(ctx, rows).QueryRow(func(i int, _ domain.LeadID, err error) {
			switch {
			case err == nil:
				created[start+i] = true
				events = append(events, chunk[i].events...)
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
