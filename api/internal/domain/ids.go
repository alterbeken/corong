// Package domain holds the types and rules that do not depend on HTTP or SQL.
package domain

import "github.com/google/uuid"

// Separate types so the compiler rejects a user ID passed where an
// organization ID belongs. A mixed-up pair would be a tenant leak.
type (
	OrgID     uuid.UUID
	UserID    uuid.UUID
	SessionID uuid.UUID
	SourceID  uuid.UUID
	PartnerID uuid.UUID
	LeadID    uuid.UUID
	APIKeyID  uuid.UUID
	ImportID  uuid.UUID
	InviteID  uuid.UUID
	NoteID    uuid.UUID
)

func (id OrgID) String() string     { return uuid.UUID(id).String() }
func (id UserID) String() string    { return uuid.UUID(id).String() }
func (id SessionID) String() string { return uuid.UUID(id).String() }
func (id SourceID) String() string  { return uuid.UUID(id).String() }
func (id PartnerID) String() string { return uuid.UUID(id).String() }
func (id LeadID) String() string    { return uuid.UUID(id).String() }
func (id APIKeyID) String() string  { return uuid.UUID(id).String() }
func (id ImportID) String() string  { return uuid.UUID(id).String() }
func (id InviteID) String() string  { return uuid.UUID(id).String() }
func (id NoteID) String() string    { return uuid.UUID(id).String() }
