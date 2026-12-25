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

type OrganizationsConfig struct {
	Store *repo.Store
	// Timezones are the ones Postgres knows, because it does the date math. Go
	// knows names that the Postgres image does not have, such as US/Pacific.
	Timezones map[string]bool
	Now       func() time.Time
	NewID     func() uuid.UUID
}

type Organizations struct{ OrganizationsConfig }

func NewOrganizations(cfg OrganizationsConfig) *Organizations { return &Organizations{cfg} }

func (s *Organizations) Get(ctx context.Context, actor domain.Actor) (queries.Organization, error) {
	if err := actor.Require(domain.PermOrgRead); err != nil {
		return queries.Organization{}, err
	}
	org, err := s.Store.GetOrganization(ctx, actor.OrgID)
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
	if c.Timezone != nil && !s.Timezones[*c.Timezone] {
		return queries.Organization{}, domain.Invalid("timezone", "unknown_timezone", "must be an IANA timezone such as Asia/Jakarta")
	}
	if c.Name != nil {
		name := strings.TrimSpace(*c.Name)
		c.Name = &name
	}
	var org queries.Organization
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		before, err := q.LockOrganization(ctx, actor.OrgID)
		if err != nil {
			return fmt.Errorf("lock organization: %w", err)
		}
		org, err = q.UpdateOrganization(ctx, queries.UpdateOrganizationParams{
			ID: actor.OrgID, Name: c.Name, Timezone: c.Timezone, StoreContactPhones: c.StoreContactPhones,
		})
		if err != nil {
			return fmt.Errorf("update organization: %w", err)
		}
		changes := organizationChanges(before, org)
		if len(changes) == 0 {
			return nil
		}
		return audit(ctx, q, actor, s.NewID(), s.Now(), "organization.updated", "organization", uuid.UUID(actor.OrgID), changes)
	})
	return org, err
}

// organizationChanges has the new value of every setting that is different.
func organizationChanges(before, after queries.Organization) map[string]any {
	changes := map[string]any{}
	if before.Name != after.Name {
		changes["name"] = after.Name
	}
	if before.Timezone != after.Timezone {
		changes["timezone"] = after.Timezone
	}
	if before.StoreContactPhones != after.StoreContactPhones {
		changes["store_contact_phones"] = after.StoreContactPhones
	}
	return changes
}
