package seed

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ErrNotTheDemo means that someone else has the slug of a demo organization.
var ErrNotTheDemo = errors.New("this organization does not belong to its demo account, so it was not replaced")

// Names of the new organizations and accounts until the old ones are gone.
const (
	nextSlug  = "next-"
	nextEmail = "next-"
)

// Everything an organization has, in an order the foreign keys allow. Events go with
// their leads, and sessions with the memberships. A table that is missing here makes
// the DELETE of the organization fail, and then nothing is changed at all.
var belongings = []string{
	"idempotency_keys", "api_keys", "import_jobs", "invites", "audit_log", "leads", "partners", "sources", "memberships",
}

// findDemo returns the organization that is to be replaced, or uuid.Nil if there is none.
func findDemo(ctx context.Context, tx pgx.Tx, p profile) (uuid.UUID, error) {
	var org uuid.UUID
	var ours bool
	err := tx.QueryRow(ctx, `
		SELECT o.id, EXISTS (
			SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
			WHERE m.org_id = o.id AND m.role = 'owner' AND u.email = $2)
		FROM organizations o WHERE o.slug = $1`, p.slug, p.owner.email).Scan(&org, &ours)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, nil
	}
	if err != nil {
		return uuid.Nil, fmt.Errorf("find organization: %w", err)
	}
	if !ours {
		return uuid.Nil, ErrNotTheDemo
	}
	return org, nil
}

// removeLeads does the part that takes long. It gets in nobody's way who only reads.
func removeLeads(ctx context.Context, tx pgx.Tx, org uuid.UUID) error {
	if _, err := tx.Exec(ctx, "DELETE FROM leads WHERE org_id = $1", org); err != nil {
		return fmt.Errorf("delete leads: %w", err)
	}
	return nil
}

// takeOver deletes what is left of the old organization and gives its names to the new
// one. From here on nobody can use the demo accounts until the transaction is over, so
// this has to be short.
func takeOver(ctx context.Context, tx pgx.Tx, p profile, old uuid.UUID) error {
	if old != uuid.Nil {
		// The accounts first, like a sign-in. The other way round both can wait for each other.
		if _, err := tx.Exec(ctx, "SELECT 1 FROM users WHERE email = ANY($1::citext[]) FOR UPDATE", []string{p.owner.email, p.viewer.email}); err != nil {
			return fmt.Errorf("lock accounts: %w", err)
		}
		if _, err := tx.Exec(ctx, "SELECT 1 FROM organizations WHERE id = $1 FOR UPDATE", old); err != nil {
			return fmt.Errorf("lock organization: %w", err)
		}
		for _, table := range belongings {
			if _, err := tx.Exec(ctx, "DELETE FROM "+pgx.Identifier{table}.Sanitize()+" WHERE org_id = $1", old); err != nil {
				return fmt.Errorf("delete %s: %w", table, err)
			}
		}
		if _, err := tx.Exec(ctx, "DELETE FROM organizations WHERE id = $1", old); err != nil {
			return fmt.Errorf("delete organization: %w", err)
		}
		if _, err := tx.Exec(ctx, "DELETE FROM users WHERE email = ANY($1::citext[])", []string{p.owner.email, p.viewer.email}); err != nil {
			return fmt.Errorf("delete accounts: %w", err)
		}
	}
	if _, err := tx.Exec(ctx, "UPDATE organizations SET slug = $1 WHERE slug = $2", p.slug, nextSlug+p.slug); err != nil {
		return fmt.Errorf("rename organization: %w", err)
	}
	for _, email := range []string{p.owner.email, p.viewer.email} {
		if _, err := tx.Exec(ctx, "UPDATE users SET email = $1 WHERE email = $2", email, nextEmail+email); err != nil {
			return fmt.Errorf("rename account: %w", err)
		}
	}
	return nil
}
