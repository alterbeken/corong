package handler

import (
	"bytes"
	"context"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/repo/queries"
	"github.com/alterbeken/corong/api/internal/service"
)

type Leads struct {
	leads *service.Leads
}

func (h Leads) ListLeads(ctx context.Context, req oapi.ListLeadsRequestObject) (oapi.ListLeadsResponseObject, error) {
	p := req.Params
	filter, err := leadFilter(oapi.ExportLeadsParams{
		Stage: p.Stage, SourceId: p.SourceId, PartnerId: p.PartnerId, ImportId: p.ImportId, From: p.From, To: p.To, Q: p.Q,
		LostReason: p.LostReason, Over30: (*oapi.ExportLeadsParamsOver30)(p.Over30),
		Sort: (*oapi.ExportLeadsParamsSort)(p.Sort),
	})
	if err != nil {
		return nil, err
	}
	filter.Limit, filter.Cursor = valueOr(p.Limit, 0), valueOr(p.Cursor, "")

	page, err := h.leads.List(ctx, middleware.ActorFrom(ctx), filter)
	if err != nil {
		return nil, err
	}
	body := oapi.LeadPage{Items: make([]oapi.Lead, len(page.Leads))}
	for i, row := range page.Leads {
		body.Items[i] = leadBody(row)
	}
	if page.Next != "" {
		body.NextCursor = &page.Next
	}
	return oapi.ListLeads200JSONResponse(body), nil
}

func (h Leads) ExportLeads(ctx context.Context, req oapi.ExportLeadsRequestObject) (oapi.ExportLeadsResponseObject, error) {
	filter, err := leadFilter(req.Params)
	if err != nil {
		return nil, err
	}
	file, err := h.leads.Export(ctx, middleware.ActorFrom(ctx), filter)
	if err != nil {
		return nil, err
	}
	disposition := `attachment; filename="prospek.csv"`
	return oapi.ExportLeads200TextcsvResponse{
		Body: bytes.NewReader(file), ContentLength: int64(len(file)),
		Headers: oapi.ExportLeads200ResponseHeaders{ContentDisposition: &disposition},
	}, nil
}

// leadFilter reads what the list and the export have in common.
func leadFilter(p oapi.ExportLeadsParams) (service.LeadFilter, error) {
	filter := service.LeadFilter{
		Stage:      (*domain.Stage)(p.Stage),
		SourceID:   (*domain.SourceID)(p.SourceId),
		PartnerID:  (*domain.PartnerID)(p.PartnerId),
		ImportID:   (*domain.ImportID)(p.ImportId),
		LostReason: (*domain.LostReason)(p.LostReason),
		Over30:     (*service.Over30)(p.Over30),
		Search:     valueOr(p.Q, ""),
	}
	if p.From != nil {
		filter.From = &p.From.Time
	}
	if p.To != nil {
		filter.To = &p.To.Time
	}
	if p.Sort != nil {
		switch *p.Sort {
		case "created_at":
			filter.Order = service.OldestFirst
		case "-created_at":
		case "waiting":
			filter.Order = service.LongestWaitFirst
		default:
			return filter, unknownValue("sort", "created_at", "-created_at", "waiting")
		}
	}
	return filter, nil
}

func (h Leads) CreateLead(ctx context.Context, req oapi.CreateLeadRequestObject) (oapi.CreateLeadResponseObject, error) {
	detail, err := h.leads.Create(ctx, middleware.ActorFrom(ctx), service.ManualLead{
		ContactName: req.Body.ContactName,
		Phone:       valueOr(req.Body.ContactPhone, ""),
		ExternalID:  valueOr(req.Body.ExternalId, ""),
		SourceID:    domain.SourceID(req.Body.SourceId),
		PartnerID:   (*domain.PartnerID)(req.Body.PartnerId),
		ValueIDR:    req.Body.ValueIdr,
		CreatedAt:   valueOr(req.Body.CreatedAt, ""),
	})
	if err != nil {
		return nil, err
	}
	return oapi.CreateLead201JSONResponse(leadDetailBody(detail)), nil
}

func (h Leads) GetLead(ctx context.Context, req oapi.GetLeadRequestObject) (oapi.GetLeadResponseObject, error) {
	detail, err := h.leads.Get(ctx, middleware.ActorFrom(ctx), domain.LeadID(req.LeadId))
	if err != nil {
		return nil, err
	}
	return oapi.GetLead200JSONResponse(leadDetailBody(detail)), nil
}

func (h Leads) MoveLead(ctx context.Context, req oapi.MoveLeadRequestObject) (oapi.MoveLeadResponseObject, error) {
	detail, err := h.leads.Move(ctx, middleware.ActorFrom(ctx), domain.LeadID(req.LeadId), service.LeadMove{
		To: domain.Stage(req.Body.Stage), ValueIDR: req.Body.ValueIdr,
		OccurredAt: valueOr(req.Body.OccurredAt, ""), WasContacted: req.Body.WasContacted,
		Lost: domain.LostOf((*domain.LostReason)(req.Body.LostReason), req.Body.LostReasonText),
	})
	if err != nil {
		return nil, err
	}
	return oapi.MoveLead201JSONResponse(leadDetailBody(detail)), nil
}

func (h Leads) UndoMove(ctx context.Context, req oapi.UndoMoveRequestObject) (oapi.UndoMoveResponseObject, error) {
	detail, err := h.leads.Undo(ctx, middleware.ActorFrom(ctx), domain.LeadID(req.LeadId), req.EventId)
	if err != nil {
		return nil, err
	}
	return oapi.UndoMove200JSONResponse(leadDetailBody(detail)), nil
}

func (h Leads) UpdateLead(ctx context.Context, req oapi.UpdateLeadRequestObject) (oapi.UpdateLeadResponseObject, error) {
	detail, err := h.leads.Update(ctx, middleware.ActorFrom(ctx), domain.LeadID(req.LeadId), service.LeadChange{
		ContactName: req.Body.ContactName,
		Phone:       req.Body.ContactPhone,
		SourceID:    (*domain.SourceID)(req.Body.SourceId),
		PartnerID:   domain.Patch[domain.PartnerID]{Set: req.Body.PartnerId.Set, Value: (*domain.PartnerID)(req.Body.PartnerId.Value)},
		ValueIDR:    req.Body.ValueIdr,
		CreatedAt:   valueOr(req.Body.CreatedAt, ""),
		LostReason:  req.Body.LostReason,
		LostText:    valueOr(req.Body.LostReasonText, ""),
	})
	if err != nil {
		return nil, err
	}
	return oapi.UpdateLead200JSONResponse(leadDetailBody(detail)), nil
}

func (h Leads) DeleteLead(ctx context.Context, req oapi.DeleteLeadRequestObject) (oapi.DeleteLeadResponseObject, error) {
	if err := h.leads.Delete(ctx, middleware.ActorFrom(ctx), domain.LeadID(req.LeadId)); err != nil {
		return nil, err
	}
	return oapi.DeleteLead204Response{}, nil
}

func leadBody(row queries.GetLeadRow) oapi.Lead {
	l := row.Lead
	body := oapi.Lead{
		Id: uuid.UUID(l.ID), ExternalId: l.ExternalID, ContactName: l.ContactName, ContactPhone: l.ContactPhone,
		Source: oapi.NamedRef{Id: uuid.UUID(l.SourceID), Name: row.SourceName}, ValueIdr: l.ValueIdr,
		Stage: oapi.Stage(l.CurrentStage), StageSince: row.StageSince, CreatedAt: l.CreatedAt, FirstContactedAt: l.FirstContactedAt, ClosedAt: l.ClosedAt,
	}
	if day := service.FollowUpOf(l); day != nil {
		body.FollowUpOn = new(date(*day))
	}
	if l.PartnerID != nil && row.PartnerName != nil {
		body.Partner = &oapi.NamedRef{Id: uuid.UUID(*l.PartnerID), Name: *row.PartnerName}
	}
	return body
}

func leadDetailBody(d service.LeadDetail) oapi.LeadDetail {
	events := make([]oapi.LeadEvent, len(d.Events))
	for i, e := range d.Events {
		events[i] = oapi.LeadEvent{
			Id: e.ID, StageFrom: (*oapi.Stage)(e.StageFrom), StageTo: oapi.Stage(e.StageTo), OccurredAt: e.OccurredAt,
			ActorKind: oapi.LeadEventActorKind(e.ActorKind), ActorName: e.ActorName, ValueIdr: e.ValueIDR,
			LostReason: (*oapi.LostReason)(e.LostReason), LostReasonText: e.LostReasonText,
		}
	}
	notes := make([]oapi.LeadNote, len(d.Notes))
	for i, n := range d.Notes {
		notes[i] = oapi.LeadNote{Id: uuid.UUID(n.ID), Text: n.Body, AuthorName: n.AuthorName, CreatedAt: n.CreatedAt}
	}
	return oapi.LeadDetail{Lead: leadBody(d.GetLeadRow), Events: events, Notes: notes, HasPhone: d.Lead.ContactPhoneHash != nil, SamePhoneLeads: d.SamePhone}
}

func valueOr[T any](p *T, fallback T) T {
	if p == nil {
		return fallback
	}
	return *p
}
