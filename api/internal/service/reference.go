package service

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

// Reference manages the sources and partners that leads point at.
type Reference struct {
	store *repo.Store
	now   func() time.Time
	newID func() uuid.UUID
}

func NewReference(store *repo.Store, now func() time.Time, newID func() uuid.UUID) *Reference {
	return &Reference{store: store, now: now, newID: newID}
}

func (s *Reference) Sources(ctx context.Context, actor domain.Actor) ([]queries.Source, error) {
	if err := actor.Require(domain.PermReferenceRead); err != nil {
		return nil, err
	}
	sources, err := s.store.ListSources(ctx, actor.OrgID)
	if err != nil {
		return nil, fmt.Errorf("list sources: %w", err)
	}
	return sources, nil
}

func (s *Reference) CreateSource(ctx context.Context, actor domain.Actor, name, kind string) (queries.Source, error) {
	if err := actor.Require(domain.PermReferenceWrite); err != nil {
		return queries.Source{}, err
	}
	if err := checkKind(&kind); err != nil {
		return queries.Source{}, err
	}
	source, err := s.store.CreateSource(ctx, queries.CreateSourceParams{
		OrgID: actor.OrgID, ID: domain.SourceID(s.newID()), Name: strings.TrimSpace(name), Kind: kind, CreatedAt: s.now(),
	})
	return source, referenceError("create source", err)
}

// UpdateSource leaves nil fields as they are.
func (s *Reference) UpdateSource(ctx context.Context, actor domain.Actor, id domain.SourceID, name, kind *string) (queries.Source, error) {
	if err := actor.Require(domain.PermReferenceWrite); err != nil {
		return queries.Source{}, err
	}
	if err := checkKind(kind); err != nil {
		return queries.Source{}, err
	}
	source, err := s.store.UpdateSource(ctx, queries.UpdateSourceParams{
		OrgID: actor.OrgID, ID: id, Name: trimmed(name), Kind: kind,
	})
	return source, referenceError("update source", err)
}

func (s *Reference) Partners(ctx context.Context, actor domain.Actor) ([]queries.Partner, error) {
	if err := actor.Require(domain.PermReferenceRead); err != nil {
		return nil, err
	}
	partners, err := s.store.ListPartners(ctx, actor.OrgID)
	if err != nil {
		return nil, fmt.Errorf("list partners: %w", err)
	}
	return partners, nil
}

func (s *Reference) CreatePartner(ctx context.Context, actor domain.Actor, name string) (queries.Partner, error) {
	if err := actor.Require(domain.PermReferenceWrite); err != nil {
		return queries.Partner{}, err
	}
	partner, err := s.store.CreatePartner(ctx, queries.CreatePartnerParams{
		OrgID: actor.OrgID, ID: domain.PartnerID(s.newID()), Name: strings.TrimSpace(name), CreatedAt: s.now(),
	})
	return partner, referenceError("create partner", err)
}

// UpdatePartner leaves nil fields as they are.
func (s *Reference) UpdatePartner(ctx context.Context, actor domain.Actor, id domain.PartnerID, name *string, active *bool) (queries.Partner, error) {
	if err := actor.Require(domain.PermReferenceWrite); err != nil {
		return queries.Partner{}, err
	}
	partner, err := s.store.UpdatePartner(ctx, queries.UpdatePartnerParams{
		OrgID: actor.OrgID, ID: id, Name: trimmed(name), Active: active,
	})
	return partner, referenceError("update partner", err)
}

func checkKind(kind *string) error {
	if kind != nil && !domain.ValidSourceKind(*kind) {
		return domain.Invalid("kind", "unknown_kind", "must be website, whatsapp, referral, ads or other")
	}
	return nil
}

func trimmed(s *string) *string {
	if s == nil {
		return nil
	}
	t := strings.TrimSpace(*s)
	return &t
}

func referenceError(action string, err error) error {
	switch {
	case err == nil:
		return nil
	case repo.IsNotFound(err):
		return domain.ErrNotFound
	case repo.Violates(err, "sources_org_id_name_key"), repo.Violates(err, "partners_org_id_name_key"):
		return domain.Invalid("name", "taken", "is already in use")
	}
	return fmt.Errorf("%s: %w", action, err)
}
