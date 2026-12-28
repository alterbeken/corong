package handler

import (
	"context"
	"time"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/service"
)

func (h Leads) ListLeadsToContact(ctx context.Context, req oapi.ListLeadsToContactRequestObject) (oapi.ListLeadsToContactResponseObject, error) {
	p := req.Params
	page, err := h.leads.ToContact(ctx, middleware.ActorFrom(ctx), service.ContactFilter{
		SourceID: (*domain.SourceID)(p.SourceId), PartnerID: (*domain.PartnerID)(p.PartnerId),
		Limit: valueOr(p.Limit, 0), Cursor: valueOr(p.Cursor, ""),
	})
	if err != nil {
		return nil, err
	}
	body := oapi.ContactPage{Items: make([]oapi.ContactItem, len(page.Leads))}
	for i, c := range page.Leads {
		body.Items[i] = oapi.ContactItem{Group: oapi.ContactItemGroup(c.Group), LastActivityAt: c.LastActivityAt, Lead: leadBody(c.GetLeadRow)}
		if c.LastNote != nil {
			body.Items[i].LastNote = &oapi.LastNote{Text: c.LastNote.Text, CreatedAt: c.LastNote.At}
		}
	}
	if page.Next != "" {
		body.NextCursor = &page.Next
	}
	return oapi.ListLeadsToContact200JSONResponse(body), nil
}

func (h Leads) CountLeadsToContact(ctx context.Context, req oapi.CountLeadsToContactRequestObject) (oapi.CountLeadsToContactResponseObject, error) {
	n, err := h.leads.CountToContact(ctx, middleware.ActorFrom(ctx), service.ContactFilter{
		SourceID: (*domain.SourceID)(req.Params.SourceId), PartnerID: (*domain.PartnerID)(req.Params.PartnerId),
	})
	if err != nil {
		return nil, err
	}
	return oapi.CountLeadsToContact200JSONResponse{
		Due: n.Due, New: n.New, Quiet: n.Quiet, NewOver30: n.NewOver30, QuietOver30: n.QuietOver30, AnyLeads: n.AnyLeads,
	}, nil
}

func (h Leads) SetFollowUp(ctx context.Context, req oapi.SetFollowUpRequestObject) (oapi.SetFollowUpResponseObject, error) {
	// Without this a misspelled field would remove the day.
	if !req.Body.FollowUpOn.Set {
		return nil, domain.Invalid("follow_up_on", "required", "is required, null removes the day")
	}
	var day *time.Time
	if picked := req.Body.FollowUpOn.Value; picked != nil {
		day = &picked.Time
	}
	detail, err := h.leads.SetFollowUp(ctx, middleware.ActorFrom(ctx), domain.LeadID(req.LeadId), day)
	if err != nil {
		return nil, err
	}
	return oapi.SetFollowUp200JSONResponse(leadDetailBody(detail)), nil
}

func (h Leads) AddLeadNote(ctx context.Context, req oapi.AddLeadNoteRequestObject) (oapi.AddLeadNoteResponseObject, error) {
	detail, err := h.leads.AddNote(ctx, middleware.ActorFrom(ctx), domain.LeadID(req.LeadId), req.Body.Text)
	if err != nil {
		return nil, err
	}
	return oapi.AddLeadNote201JSONResponse(leadDetailBody(detail)), nil
}

func (h Leads) DeleteLeadNote(ctx context.Context, req oapi.DeleteLeadNoteRequestObject) (oapi.DeleteLeadNoteResponseObject, error) {
	detail, err := h.leads.DeleteNote(ctx, middleware.ActorFrom(ctx), domain.LeadID(req.LeadId), domain.NoteID(req.NoteId))
	if err != nil {
		return nil, err
	}
	return oapi.DeleteLeadNote200JSONResponse(leadDetailBody(detail)), nil
}
