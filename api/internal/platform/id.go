package platform

import "github.com/google/uuid"

// NewID returns a UUIDv7. Those sort by creation time, which keeps inserts at
// the end of the primary key index.
func NewID() uuid.UUID { return uuid.Must(uuid.NewV7()) }
