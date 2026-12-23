// Package domain holds the types and rules that do not depend on HTTP or SQL.
package domain

import "github.com/google/uuid"

// Separate types so the compiler rejects a user ID passed where an
// organization ID belongs. A mixed-up pair would be a tenant leak.
type (
	OrgID     uuid.UUID
	UserID    uuid.UUID
	SessionID uuid.UUID
)

func (id OrgID) String() string     { return uuid.UUID(id).String() }
func (id UserID) String() string    { return uuid.UUID(id).String() }
func (id SessionID) String() string { return uuid.UUID(id).String() }
