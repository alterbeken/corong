package service

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

func (s *Organizations) Members(ctx context.Context, actor domain.Actor) ([]queries.ListMembersRow, error) {
	if err := actor.Require(domain.PermMembersRead); err != nil {
		return nil, err
	}
	members, err := s.Store.ListMembers(ctx, actor.OrgID)
	if err != nil {
		return nil, fmt.Errorf("list members: %w", err)
	}
	return members, nil
}

func (s *Organizations) SetRole(ctx context.Context, actor domain.Actor, id domain.UserID, role domain.Role) (queries.GetMemberRow, error) {
	if err := actor.Require(domain.PermMembersManage); err != nil {
		return queries.GetMemberRow{}, err
	}
	if !role.Valid() {
		return queries.GetMemberRow{}, unknownRole()
	}
	var member queries.GetMemberRow
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		var err error
		if member, err = lockMember(ctx, q, actor, id, role); err != nil {
			return err
		}
		if member.Role == role {
			return nil
		}
		err = q.SetMemberRole(ctx, queries.SetMemberRoleParams{OrgID: actor.OrgID, UserID: id, Role: role})
		if err != nil {
			return fmt.Errorf("set member role: %w", err)
		}
		if err := keepAnOwner(ctx, q, actor.OrgID); err != nil {
			return err
		}
		from := member.Role
		member.Role = role
		err = audit(ctx, q, actor, s.NewID(), s.Now(), "member.role_changed", "member", uuid.UUID(id),
			map[string]any{"from": from, "to": role})
		if err != nil {
			return err
		}
		return dropOrphanedInvites(ctx, q, actor, s.NewID, s.Now())
	})
	return member, err
}

// Remove ends the membership and with it every session in this organization. The
// account stays.
func (s *Organizations) Remove(ctx context.Context, actor domain.Actor, id domain.UserID) error {
	if err := actor.Require(domain.PermMembersManage); err != nil {
		return err
	}
	return s.Store.InTx(ctx, func(q *queries.Queries) error {
		member, err := lockMember(ctx, q, actor, id, domain.RoleViewer)
		if err != nil {
			return err
		}
		if err := q.RemoveMember(ctx, queries.RemoveMemberParams{OrgID: actor.OrgID, UserID: id}); err != nil {
			return fmt.Errorf("remove member: %w", err)
		}
		if err := keepAnOwner(ctx, q, actor.OrgID); err != nil {
			return err
		}
		err = audit(ctx, q, actor, s.NewID(), s.Now(), "member.removed", "member", uuid.UUID(id),
			map[string]any{"role": member.Role})
		if err != nil {
			return err
		}
		return dropOrphanedInvites(ctx, q, actor, s.NewID, s.Now())
	})
}

// lockMember returns a member the actor may give the new role. Until the
// transaction ends nobody else can change members or invites of the organization.
func lockMember(ctx context.Context, q *queries.Queries, actor domain.Actor, id domain.UserID, role domain.Role) (queries.GetMemberRow, error) {
	actorRole, err := lockMembers(ctx, q, actor)
	if err != nil {
		return queries.GetMemberRow{}, err
	}
	member, err := q.GetMember(ctx, queries.GetMemberParams{OrgID: actor.OrgID, UserID: id})
	if repo.IsNotFound(err) {
		return member, domain.ErrNotFound
	}
	if err != nil {
		return member, fmt.Errorf("get member: %w", err)
	}
	if !actorRole.MayAppoint(member.Role) || !actorRole.MayAppoint(role) {
		return member, domain.ErrForbidden
	}
	return member, nil
}

// lockMembers makes changes to members, invites and API keys of one organization
// take turns. It returns the role the actor has now: the one from the start of the
// request may have been taken away while this one waited.
func lockMembers(ctx context.Context, q *queries.Queries, actor domain.Actor) (domain.Role, error) {
	if _, err := q.LockOrganization(ctx, actor.OrgID); err != nil {
		return "", fmt.Errorf("lock organization: %w", err)
	}
	role, err := q.GetMemberRole(ctx, queries.GetMemberRoleParams{OrgID: actor.OrgID, UserID: actor.UserID})
	if repo.IsNotFound(err) {
		return "", domain.ErrForbidden
	}
	if err != nil {
		return "", fmt.Errorf("get member role: %w", err)
	}
	return role, nil
}

// keepAnOwner runs after a change and undoes it if nobody would be left who can
// appoint owners.
func keepAnOwner(ctx context.Context, q *queries.Queries, org domain.OrgID) error {
	owners, err := q.CountOwners(ctx, org)
	if err != nil {
		return fmt.Errorf("count owners: %w", err)
	}
	if owners == 0 {
		return domain.ErrLastOwner
	}
	return nil
}

func unknownRole() error {
	return domain.Invalid("role", "unknown_role", "must be owner, admin or viewer")
}
