package domain

type Role string

const (
	RoleOwner  Role = "owner"
	RoleAdmin  Role = "admin"
	RoleViewer Role = "viewer"
)

func (r Role) Valid() bool { return r == RoleOwner || r == RoleAdmin || r == RoleViewer }

type Permission string

const (
	PermOrgRead     Permission = "org:read"
	PermOrgUpdate   Permission = "org:update"
	PermMembersRead Permission = "members:read"
	// Roles, removals and invites. MayAppoint narrows it down.
	PermMembersManage Permission = "members:manage"
	PermAuditRead     Permission = "audit:read"
	// Sources and partners.
	PermReferenceRead  Permission = "reference:read"
	PermReferenceWrite Permission = "reference:write"
	PermLeadsRead      Permission = "leads:read"
	PermLeadsWrite     Permission = "leads:write"
	PermLeadsDelete    Permission = "leads:delete"
	PermImport         Permission = "leads:import"
	PermAnalyticsRead  Permission = "analytics:read"
	// Full phone numbers. Everyone else gets them masked.
	PermPhonesRead    Permission = "phones:read"
	PermAPIKeysManage Permission = "api-keys:manage"
)

// Can is the role matrix from docs/authz.md. An unknown role can do nothing.
func (r Role) Can(p Permission) bool {
	switch p {
	case PermOrgRead, PermReferenceRead, PermLeadsRead, PermAnalyticsRead:
		return r == RoleOwner || r == RoleAdmin || r == RoleViewer
	case PermOrgUpdate, PermMembersRead, PermMembersManage, PermAuditRead, PermReferenceWrite, PermLeadsWrite, PermLeadsDelete,
		PermImport, PermPhonesRead, PermAPIKeysManage:
		return r == RoleOwner || r == RoleAdmin
	}
	return false
}

// MayAppoint says whether someone with this role may give the other role to
// people, or change or remove someone who has it. Only an owner can do that with
// owners, or any admin could take over the organization.
func (r Role) MayAppoint(other Role) bool {
	switch other {
	case RoleOwner:
		return r == RoleOwner
	case RoleAdmin, RoleViewer:
		return r.Can(PermMembersManage)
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

// KeyActor is a machine that sent a valid API key. It can add leads to one
// organization and nothing else, so it has no role.
type KeyActor struct {
	OrgID OrgID
	KeyID APIKeyID
	// RequireSignature means the key only works for signed requests.
	RequireSignature bool
}
