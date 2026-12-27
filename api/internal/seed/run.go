package seed

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/platform"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

const (
	timezone  = "Asia/Jakarta"
	copyBatch = 10_000
)

// ErrAlreadySeeded means the demo organizations exist. Nothing is changed then.
var ErrAlreadySeeded = errors.New("the demo organizations already exist")

type Options struct {
	Seed   uint64
	Leads  int
	Until  time.Time
	Secret auth.DataSecret
	// OwnerPassword opens the accounts that can change things, ViewerPassword the
	// read-only ones.
	OwnerPassword, ViewerPassword string
	// Replace deletes the demo organizations that are there, with everything in them.
	Replace bool
}

type Account struct{ Organization, Role, Email string }

// Run adds the demo organizations in one transaction. Unless it is told to replace
// them, it never changes or deletes anything that is already there. Whoever has the
// demo open meanwhile sees the old data until the new one is complete.
func Run(ctx context.Context, pool *pgxpool.Pool, opts Options) ([]Account, error) {
	loc, err := time.LoadLocation(timezone)
	if err != nil {
		return nil, fmt.Errorf("load timezone: %w", err)
	}
	year, month, day := opts.Until.In(loc).Date()
	opts.Until = time.Date(year, month, day, 0, 0, 0, 0, loc)

	hashes := passwordHashes{owner: auth.HashPassword(opts.OwnerPassword), viewer: auth.HashPassword(opts.ViewerPassword)}
	var accounts []Account
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// Every event is checked against its lead. Planned one by one, as the API does
		// it, those checks read all leads of an organization the statistics do not know
		// yet, which made the second run five times as slow as the first.
		if _, err := tx.Exec(ctx, "SET LOCAL plan_cache_mode = force_generic_plan"); err != nil {
			return fmt.Errorf("set plan_cache_mode: %w", err)
		}
		old := make([]uuid.UUID, len(profiles))
		if opts.Replace {
			// A second one waits here for the first.
			if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtext('corong seed -replace'))"); err != nil {
				return fmt.Errorf("wait for another run: %w", err)
			}
			for i, p := range profiles {
				var err error
				if old[i], err = findDemo(ctx, tx, p); err != nil {
					return fmt.Errorf("replace %s: %w", p.name, err)
				}
			}
		}
		for _, p := range profiles {
			if err := addOrganization(ctx, tx, p, opts, loc, hashes); err != nil {
				return fmt.Errorf("%s: %w", p.name, err)
			}
			accounts = append(accounts, Account{p.name, "owner", p.owner.email}, Account{p.name, "viewer", p.viewer.email})
		}
		if !opts.Replace {
			return nil
		}
		for i, p := range profiles {
			if err := removeLeads(ctx, tx, old[i]); err != nil {
				return fmt.Errorf("replace %s: %w", p.name, err)
			}
		}
		for i, p := range profiles {
			if err := takeOver(ctx, tx, p, old[i]); err != nil {
				return fmt.Errorf("replace %s: %w", p.name, err)
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	// Otherwise the planner knows nothing about the new rows until autovacuum comes by,
	// and the space of replaced ones is not used again. A database that sleeps when
	// nobody uses it may never get that far.
	if _, err := pool.Exec(ctx, "VACUUM (ANALYZE) leads, lead_events, lead_notes"); err != nil {
		return nil, fmt.Errorf("vacuum: %w", err)
	}
	return accounts, nil
}

type passwordHashes struct{ owner, viewer string }

func addOrganization(ctx context.Context, tx pgx.Tx, p profile, opts Options, loc *time.Location, hashes passwordHashes) error {
	q := queries.New(tx)
	start := opts.Until.AddDate(0, 0, -historyDays)
	org := domain.OrgID(uuid.New())
	slug, ownerAccount, viewerAccount := p.slug, p.owner, p.viewer
	if opts.Replace {
		slug = nextSlug + slug
		ownerAccount.email = nextEmail + ownerAccount.email
		viewerAccount.email = nextEmail + viewerAccount.email
	}
	created, err := q.CreateOrganization(ctx, queries.CreateOrganizationParams{ID: org, Name: p.name, Slug: slug, CreatedAt: start})
	if err != nil {
		return fmt.Errorf("create organization: %w", err)
	}
	if created == 0 {
		return ErrAlreadySeeded
	}
	owner, err := addMember(ctx, q, org, ownerAccount, domain.RoleOwner, start, hashes.owner)
	if err != nil {
		return err
	}
	if _, err := addMember(ctx, q, org, viewerAccount, domain.RoleViewer, start, hashes.viewer); err != nil {
		return err
	}

	sources := make([]domain.SourceID, len(p.sources))
	for i, s := range p.sources {
		// In order, because the web app gives out the colors by ID. With random ones every
		// renewal of the demo would shuffle them.
		sources[i] = domain.SourceID(platform.NewID())
		_, err := q.CreateSource(ctx, queries.CreateSourceParams{OrgID: org, ID: sources[i], Name: s.name, Kind: s.kind, CreatedAt: start})
		if err != nil {
			return fmt.Errorf("create source: %w", err)
		}
	}
	partners := make([]domain.PartnerID, len(p.partners))
	for i, partner := range p.partners {
		partners[i] = domain.PartnerID(uuid.New())
		_, err := q.CreatePartner(ctx, queries.CreatePartnerParams{OrgID: org, ID: partners[i], Name: partner.name, CreatedAt: start})
		if err != nil {
			return fmt.Errorf("create partner: %w", err)
		}
	}

	g := newGenerator(p, opts.Seed, opts.Until, loc)
	total := int(float64(opts.Leads) * p.share)
	for done := 0; done < total; done += copyBatch {
		leads := make([]Lead, min(copyBatch, total-done))
		for i := range leads {
			leads[i] = g.next()
		}
		if err := copyLeads(ctx, tx, org, owner, sources, partners, leads, opts.Secret); err != nil {
			return err
		}
	}
	return nil
}

func addMember(ctx context.Context, q *queries.Queries, org domain.OrgID, who person, role domain.Role, at time.Time, passwordHash string) (domain.UserID, error) {
	id := domain.UserID(uuid.New())
	created, err := q.CreateUser(ctx, queries.CreateUserParams{ID: id, Email: who.email, PasswordHash: passwordHash, DisplayName: who.name, CreatedAt: at})
	if err != nil {
		return id, fmt.Errorf("create user: %w", err)
	}
	if created == 0 {
		return id, ErrAlreadySeeded
	}
	if err := q.CreateMembership(ctx, queries.CreateMembershipParams{OrgID: org, UserID: id, Role: role, CreatedAt: at}); err != nil {
		return id, fmt.Errorf("create membership: %w", err)
	}
	return id, nil
}

var leadColumns = []string{
	"org_id", "id", "external_id", "source_id", "partner_id", "contact_name", "contact_phone_hash", "value_idr",
	"current_stage", "created_at", "first_contacted_at", "closed_at", "follow_up_on",
}

var noteColumns = []string{"org_id", "id", "lead_id", "body", "created_by", "created_at"}

func copyLeads(ctx context.Context, tx pgx.Tx, org domain.OrgID, owner domain.UserID, sources []domain.SourceID, partners []domain.PartnerID, leads []Lead, secret auth.DataSecret) error {
	var events []queries.InsertLeadEventsParams
	rows := pgx.CopyFromSlice(len(leads), func(i int) ([]any, error) {
		l := leads[i]
		return []any{
			org, l.ID, l.ExternalID, sources[l.Source], partners[l.Partner], l.ContactName, secret.PhoneHash(org, l.Phone), l.Value,
			l.State.Stage, l.CreatedAt, l.State.FirstContactedAt, l.State.ClosedAt, l.FollowUpOn,
		}, nil
	})
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"leads"}, leadColumns, rows); err != nil {
		return fmt.Errorf("copy leads: %w", err)
	}
	for _, l := range leads {
		event := queries.InsertLeadEventsParams{
			OrgID: org, LeadID: l.ID, StageTo: domain.StageNew, OccurredAt: l.CreatedAt,
			ActorKind: "user", ActorID: uuid.UUID(owner), Meta: []byte("{}"),
		}
		events = append(events, event)
		for _, step := range l.Steps {
			from := event.StageTo
			event.StageFrom, event.StageTo, event.OccurredAt = &from, step.Stage, step.At
			if step.Stage == domain.StageLost {
				event.LostReason, event.LostReasonText = l.Lost.Columns()
			}
			events = append(events, event)
		}
	}
	if _, err := queries.New(tx).InsertLeadEvents(ctx, events); err != nil {
		return fmt.Errorf("copy lead events: %w", err)
	}
	var notes [][]any
	for _, l := range leads {
		if l.Note != "" {
			notes = append(notes, []any{org, uuid.New(), l.ID, l.Note, owner, l.NotedAt})
		}
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"lead_notes"}, noteColumns, pgx.CopyFromRows(notes)); err != nil {
		return fmt.Errorf("copy notes: %w", err)
	}
	return nil
}
