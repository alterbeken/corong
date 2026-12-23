package handler

import (
	"context"
	"crypto/sha256"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/repo/queries"
	"github.com/alterbeken/corong/api/internal/service"
)

type Ingestion struct {
	ingestion *service.Ingestion
}

func (h Ingestion) ListApiKeys(ctx context.Context, _ oapi.ListApiKeysRequestObject) (oapi.ListApiKeysResponseObject, error) {
	keys, err := h.ingestion.Keys(ctx, middleware.ActorFrom(ctx))
	if err != nil {
		return nil, err
	}
	items := make([]oapi.ApiKey, len(keys))
	for i, k := range keys {
		items[i] = apiKeyBody(k)
	}
	return oapi.ListApiKeys200JSONResponse{Items: items}, nil
}

func (h Ingestion) CreateApiKey(ctx context.Context, req oapi.CreateApiKeyRequestObject) (oapi.CreateApiKeyResponseObject, error) {
	created, err := h.ingestion.CreateKey(ctx, middleware.ActorFrom(ctx), req.Body.Name, valueOr(req.Body.RequireSignature, false))
	if err != nil {
		return nil, err
	}
	return oapi.CreateApiKey201JSONResponse{
		ApiKey: apiKeyBody(created.ApiKey), Key: created.Key, SigningSecret: created.SigningSecret,
	}, nil
}

func (h Ingestion) RevokeApiKey(ctx context.Context, req oapi.RevokeApiKeyRequestObject) (oapi.RevokeApiKeyResponseObject, error) {
	if err := h.ingestion.RevokeKey(ctx, middleware.ActorFrom(ctx), domain.APIKeyID(req.ApiKeyId)); err != nil {
		return nil, err
	}
	return oapi.RevokeApiKey204Response{}, nil
}

func (h Ingestion) IngestLeads(ctx context.Context, req oapi.IngestLeadsRequestObject) (oapi.IngestLeadsResponseObject, error) {
	actor, raw := middleware.KeyActorFrom(ctx)
	hash := sha256.Sum256(raw)
	batch := service.Batch{
		IdempotencyKey: req.Params.IdempotencyKey, Hash: hash[:], Leads: make([]domain.LeadDraft, len(req.Body.Leads)),
	}
	for i, l := range req.Body.Leads {
		batch.Leads[i] = domain.LeadDraft{
			ExternalID: valueOr(l.ExternalId, ""), ContactName: l.ContactName, Phone: valueOr(l.ContactPhone, ""),
			Source: l.Source, Partner: valueOr(l.Partner, ""), ValueIDR: l.ValueIdr, CreatedAt: valueOr(l.CreatedAt, time.Time{}),
		}
	}
	result, replayed, err := h.ingestion.Ingest(ctx, actor, batch)
	if err != nil {
		return nil, err
	}

	body := oapi.IngestLeads200JSONResponse{}
	body.Body.Leads = make([]oapi.IngestedLead, len(result.LeadIDs))
	for i, id := range result.LeadIDs {
		if id == nil {
			body.Body.Duplicates++
			body.Body.Leads[i].Status = oapi.Duplicate
			continue
		}
		body.Body.Created++
		body.Body.Leads[i] = oapi.IngestedLead{Id: id, Status: oapi.Created}
	}
	if replayed {
		yes := "true"
		body.Headers.IdempotencyReplayed = &yes
	}
	return body, nil
}

func apiKeyBody(k queries.ApiKey) oapi.ApiKey {
	return oapi.ApiKey{
		Id: uuid.UUID(k.ID), Name: k.Name, Prefix: k.KeyPrefix, RequireSignature: k.RequireSignature,
		CreatedAt: k.CreatedAt, LastUsedAt: k.LastUsedAt, RevokedAt: k.RevokedAt,
	}
}
