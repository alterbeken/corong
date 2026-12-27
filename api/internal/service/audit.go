package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

type AuditPage struct {
	Entries []queries.ListAuditLogRow
	// Next is empty on the last page.
	Next string
}

// AuditLog lists who changed what. A limit of 0 means the usual page.
func (s *Organizations) AuditLog(ctx context.Context, actor domain.Actor, limit int, cursorText string) (AuditPage, error) {
	if err := actor.Require(domain.PermAuditRead); err != nil {
		return AuditPage{}, err
	}
	if limit == 0 {
		limit = defaultPageSize
	}
	after, err := readCursor(cursorText, partOpen)
	if err != nil {
		return AuditPage{}, err
	}
	// One row more than asked for tells whether there is another page.
	rows, err := s.Store.ListAuditLog(ctx, queries.ListAuditLogParams{
		OrgID: actor.OrgID, AfterCreatedAt: after.at, AfterID: after.id, MaxRows: int32(limit) + 1, //nolint:gosec // at most 100
	})
	if err != nil {
		return AuditPage{}, fmt.Errorf("list audit log: %w", err)
	}
	page := AuditPage{Entries: rows}
	if len(rows) > limit {
		page.Entries = rows[:limit]
		last := rows[limit-1]
		page.Next = cursor(position{at: &last.CreatedAt, id: &last.ID})
	}
	return page, nil
}

// audit must never get contact data in meta, the log is kept for good.
func audit(ctx context.Context, q *queries.Queries, actor domain.Actor, entryID uuid.UUID, now time.Time, action, entity string, entityID uuid.UUID, meta map[string]any) error {
	if meta == nil {
		meta = map[string]any{}
	}
	text, err := json.Marshal(meta)
	if err != nil {
		return errors.New("write audit meta")
	}
	err = q.InsertAuditEntry(ctx, queries.InsertAuditEntryParams{
		ID: entryID, OrgID: actor.OrgID, ActorUserID: actor.UserID, Action: action,
		Entity: entity, EntityID: entityID, Meta: text, CreatedAt: now,
	})
	if err != nil {
		return fmt.Errorf("insert audit entry: %w", err)
	}
	return nil
}
