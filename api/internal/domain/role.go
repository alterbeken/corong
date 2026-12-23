package domain

type Role string

const (
	RoleOwner  Role = "owner"
	RoleAdmin  Role = "admin"
	RoleViewer Role = "viewer"
)

type Permission string

const (
	PermOrgRead     Permission = "org:read"
	PermOrgUpdate   Permission = "org:update"
	PermMembersRead Permission = "members:read"
)

// Can is the role matrix from docs/authz.md. An unknown role can do nothing.
func (r Role) Can(p Permission) bool {
	switch p {
	case PermOrgRead:
		return r == RoleOwner || r == RoleAdmin || r == RoleViewer
	case PermOrgUpdate, PermMembersRead:
		return r == RoleOwner || r == RoleAdmin
	}
	return false
}

// Actor is who is making a request, and in which organization. It only comes
// from a verified session, never from request input.
type Actor struct {
	UserID    UserID
	OrgID     OrgID
	SessionID SessionID
	Role      Role
}

func (a Actor) Require(p Permission) error {
	if !a.Role.Can(p) {
		return ErrForbidden
	}
	return nil
}
