package service

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

// Every page of a lead has all of its notes.
const maxNotes = 200

// ContactFilter leaves out whatever is nil.
type ContactFilter struct {
	SourceID  *domain.SourceID
	PartnerID *domain.PartnerID
	Limit     int
	Cursor    string
}

type ContactPage struct {
	Leads []Contact
	// Next is empty on the last page.
	Next string
}

// Contact is a lead that somebody has to get in touch with today.
type Contact struct {
	queries.GetLeadRow
	Group ContactGroup
	// LastActivityAt is the last move or note of a lead in the group quiet.
	LastActivityAt *time.Time
	// LastNote is nil without a note.
	LastNote *ContactNote
}

// ContactNote is the start of a note, enough to know what was said.
type ContactNote struct {
	Text string
	At   time.Time
}

type ContactGroup string

const (
	ContactDue   ContactGroup = "due"
	ContactNew   ContactGroup = "new"
	ContactQuiet ContactGroup = "quiet"
)

// The groups in their order. The query numbers them from 1.
var contactGroups = []ContactGroup{ContactDue, ContactNew, ContactQuiet}

// contactDays has the limits of today. The clock is that of the organization.
func contactDays(ctx context.Context, q *queries.Queries, org domain.OrgID, now time.Time) (domain.ContactDays, error) {
	loc, err := locationOf(ctx, q, org)
	if err != nil {
		return domain.ContactDays{}, err
	}
	return domain.ContactDaysAt(now, loc), nil
}

// ToContact lists who has to be contacted today, one group after the other.
func (s *Leads) ToContact(ctx context.Context, actor domain.Actor, f ContactFilter) (ContactPage, error) {
	if err := actor.Require(domain.PermLeadsRead); err != nil {
		return ContactPage{}, err
	}
	if f.Limit == 0 {
		f.Limit = defaultPageSize
	}
	after, err := readCursor(f.Cursor, listPart(ContactDue), listPart(ContactNew), listPart(ContactQuiet))
	if err != nil {
		return ContactPage{}, err
	}
	days, err := contactDays(ctx, s.Store.Queries, actor.OrgID, s.Now())
	if err != nil {
		return ContactPage{}, err
	}
	params := queries.ListLeadsToContactParams{
		OrgID: actor.OrgID, SourceID: (*uuid.UUID)(f.SourceID), PartnerID: (*uuid.UUID)(f.PartnerID),
		Today: days.Today, QuietFrom: days.QuietFrom, QuietTo: days.QuietTo,
		AfterSince: after.at, AfterID: after.id,
		// One row more than asked for tells whether there is another page.
		MaxRows: int32(f.Limit) + 1, //nolint:gosec // at most 100
	}
	for i, group := range contactGroups {
		if after.part == listPart(group) {
			params.AfterPart = int32(i) + 1 //nolint:gosec // there are three
		}
	}
	rows, err := s.Store.ListLeadsToContact(ctx, params)
	if err != nil {
		return ContactPage{}, fmt.Errorf("list leads to contact: %w", err)
	}
	var page ContactPage
	if len(rows) > f.Limit {
		rows = rows[:f.Limit]
		last := rows[f.Limit-1]
		page.Next = cursor(position{&last.Since, (*uuid.UUID)(&last.Lead.ID), listPart(contactGroups[last.Part-1])})
	}
	page.Leads = make([]Contact, len(rows))
	for i, row := range rows {
		maskFor(actor, &row.Lead)
		page.Leads[i] = Contact{
			GetLeadRow: queries.GetLeadRow{Lead: row.Lead, SourceName: row.SourceName, PartnerName: row.PartnerName, StageSince: row.StageSince},
			Group:      contactGroups[row.Part-1],
		}
		if page.Leads[i].Group == ContactQuiet {
			page.Leads[i].LastActivityAt = &row.Since
		}
		if row.NoteText != "" {
			page.Leads[i].LastNote = &ContactNote{Text: row.NoteText, At: row.NoteAt}
		}
	}
	return page, nil
}

// CountToContact counts the groups of ToContact, and the leads that are too old for them.
func (s *Leads) CountToContact(ctx context.Context, actor domain.Actor, f ContactFilter) (queries.CountLeadsToContactRow, error) {
	if err := actor.Require(domain.PermLeadsRead); err != nil {
		return queries.CountLeadsToContactRow{}, err
	}
	days, err := contactDays(ctx, s.Store.Queries, actor.OrgID, s.Now())
	if err != nil {
		return queries.CountLeadsToContactRow{}, err
	}
	counts, err := s.Store.CountLeadsToContact(ctx, queries.CountLeadsToContactParams{
		OrgID: actor.OrgID, SourceID: (*uuid.UUID)(f.SourceID), PartnerID: (*uuid.UUID)(f.PartnerID),
		Today: days.Today, QuietFrom: days.QuietFrom, QuietTo: days.QuietTo,
	})
	if err != nil {
		return counts, fmt.Errorf("count leads to contact: %w", err)
	}
	return counts, nil
}

// FollowUpOf is the day to get in touch with a lead again. A version of the API from before
// there were such days leaves them on leads it closes, so they do not count there.
func FollowUpOf(lead queries.Lead) *time.Time {
	if lead.ClosedAt != nil {
		return nil
	}
	return lead.FollowUpOn
}

// SetFollowUp picks the day to get in touch again, or removes it.
func (s *Leads) SetFollowUp(ctx context.Context, actor domain.Actor, id domain.LeadID, day *time.Time) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsWrite); err != nil {
		return LeadDetail{}, err
	}
	var detail LeadDetail
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		lead, _, err := lockLead(ctx, q, actor.OrgID, id)
		if err != nil {
			return err
		}
		if lead.CurrentStage.Closed() {
			return domain.ErrLeadClosed
		}
		if day != nil {
			days, err := contactDays(ctx, q, actor.OrgID, s.Now())
			if err != nil {
				return err
			}
			if err := domain.CheckFollowUp(*day, days.Today); err != nil {
				return err
			}
		}
		if err := q.SetFollowUp(ctx, queries.SetFollowUpParams{OrgID: actor.OrgID, ID: id, FollowUpOn: day}); err != nil {
			return fmt.Errorf("set follow-up: %w", err)
		}
		if err := q.ForgetMovedFollowUps(ctx, queries.ForgetMovedFollowUpsParams{OrgID: actor.OrgID, LeadID: id}); err != nil {
			return fmt.Errorf("forget earlier follow-ups: %w", err)
		}
		detail, err = leadDetail(ctx, q, actor, id)
		return err
	})
	return detail, err
}

// AddNote writes a note. The text must not get into errors or the log.
func (s *Leads) AddNote(ctx context.Context, actor domain.Actor, id domain.LeadID, text string) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsWrite); err != nil {
		return LeadDetail{}, err
	}
	text, err := domain.CleanNote(text)
	if err != nil {
		return LeadDetail{}, err
	}
	var detail LeadDetail
	err = s.Store.InTx(ctx, func(q *queries.Queries) error {
		// Two notes at the same time take turns, or they could both be the last one.
		if _, err := q.LockLead(ctx, queries.LockLeadParams{OrgID: actor.OrgID, ID: id}); repo.IsNotFound(err) {
			return domain.ErrNotFound
		} else if err != nil {
			return fmt.Errorf("lock lead: %w", err)
		}
		notes, err := q.CountLeadNotes(ctx, queries.CountLeadNotesParams{OrgID: actor.OrgID, LeadID: id})
		if err != nil {
			return fmt.Errorf("count lead notes: %w", err)
		}
		if notes >= maxNotes {
			return domain.Invalid("text", "too_many_notes", "cannot be added, a lead has at most 200 notes")
		}
		err = q.InsertLeadNote(ctx, queries.InsertLeadNoteParams{
			OrgID: actor.OrgID, ID: domain.NoteID(s.NewID()), LeadID: id, Body: text, CreatedBy: actor.UserID, CreatedAt: s.Now(),
		})
		if err != nil {
			return fmt.Errorf("insert lead note: %w", err)
		}
		detail, err = leadDetail(ctx, q, actor, id)
		return err
	})
	return detail, err
}

// DeleteNote deletes a note, whoever wrote it. The audit log does not keep the text.
func (s *Leads) DeleteNote(ctx context.Context, actor domain.Actor, id domain.LeadID, note domain.NoteID) (LeadDetail, error) {
	if err := actor.Require(domain.PermLeadsWrite); err != nil {
		return LeadDetail{}, err
	}
	var detail LeadDetail
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		deleted, err := q.DeleteLeadNote(ctx, queries.DeleteLeadNoteParams{OrgID: actor.OrgID, LeadID: id, ID: note})
		if err != nil {
			return fmt.Errorf("delete lead note: %w", err)
		}
		if deleted == 0 {
			return domain.ErrNotFound
		}
		if err := audit(ctx, q, actor, s.NewID(), s.Now(), "lead.note_deleted", "lead", uuid.UUID(id), nil); err != nil {
			return err
		}
		detail, err = leadDetail(ctx, q, actor, id)
		return err
	})
	return detail, err
}
