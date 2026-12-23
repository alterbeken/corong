package service

import (
	"context"
	"fmt"
	"strings"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

type Organizations struct {
	store     *repo.Store
	timezones map[string]bool
}

// NewOrganizations takes the timezones from Postgres, because it does the date
// math. Go knows names that the Postgres image does not have, such as US/Pacific.
func NewOrganizations(store *repo.Store, timezones map[string]bool) *Organizations {
	return &Organizations{store: store, timezones: timezones}
}

func (s *Organizations) Get(ctx context.Context, actor domain.Actor) (queries.Organization, error) {
	if err := actor.Require(domain.PermOrgRead); err != nil {
		return queries.Organization{}, err
	}
	org, err := s.store.GetOrganization(ctx, actor.OrgID)
	if err != nil {
		return org, fmt.Errorf("get organization: %w", err)
	}
	return org, nil
}

// OrganizationChange leaves nil fields as they are.
type OrganizationChange struct {
	Name               *string
	Timezone           *string
	StoreContactPhones *bool
}

func (s *Organizations) Update(ctx context.Context, actor domain.Actor, c OrganizationChange) (queries.Organization, error) {
	if err := actor.Require(domain.PermOrgUpdate); err != nil {
		return queries.Organization{}, err
	}
	if c.Timezone != nil && !s.timezones[*c.Timezone] {
		return queries.Organization{}, domain.Invalid("timezone", "unknown_timezone", "must be an IANA timezone such as Asia/Jakarta")
	}
	if c.Name != nil {
		name := strings.TrimSpace(*c.Name)
		c.Name = &name
	}
	org, err := s.store.UpdateOrganization(ctx, queries.UpdateOrganizationParams{
		ID: actor.OrgID, Name: c.Name, Timezone: c.Timezone, StoreContactPhones: c.StoreContactPhones,
	})
	if err != nil {
		return org, fmt.Errorf("update organization: %w", err)
	}
	return org, nil
}

func (s *Organizations) Members(ctx context.Context, actor domain.Actor) ([]queries.ListMembersRow, error) {
	if err := actor.Require(domain.PermMembersRead); err != nil {
		return nil, err
	}
	members, err := s.store.ListMembers(ctx, actor.OrgID)
	if err != nil {
		return nil, fmt.Errorf("list members: %w", err)
	}
	return members, nil
}
