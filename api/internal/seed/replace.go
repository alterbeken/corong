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

// Everything an organization has, in an order the foreign keys allow. Events go with
// their leads, and sessions with the memberships. A table that is missing here makes
// the last DELETE fail, and then nothing is changed at all.
var belongings = []string{
	"idempotency_keys", "api_keys", "import_jobs", "invites", "audit_log", "leads", "partners", "sources", "memberships",
}

// remove deletes one demo organization and its accounts, if it is there.
func remove(ctx context.Context, tx pgx.Tx, p profile) error {
	var org uuid.UUID
	var ours bool
	err := tx.QueryRow(ctx, `
		SELECT o.id, EXISTS (
			SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
			WHERE m.org_id = o.id AND m.role = 'owner' AND u.email = $2)
		FROM organizations o WHERE o.slug = $1 FOR UPDATE`, p.slug, p.owner.email).Scan(&org, &ours)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("find organization: %w", err)
	}
	if !ours {
		return ErrNotTheDemo
	}
	for _, table := range belongings {
		if _, err := tx.Exec(ctx, "DELETE FROM "+pgx.Identifier{table}.Sanitize()+" WHERE org_id = $1", org); err != nil {
			return fmt.Errorf("delete %s: %w", table, err)
		}
	}
	if _, err := tx.Exec(ctx, "DELETE FROM organizations WHERE id = $1", org); err != nil {
		return fmt.Errorf("delete organization: %w", err)
	}
	if _, err := tx.Exec(ctx, "DELETE FROM users WHERE email = ANY($1::citext[])", []string{p.owner.email, p.viewer.email}); err != nil {
		return fmt.Errorf("delete accounts: %w", err)
	}
	return nil
}
