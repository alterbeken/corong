package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/ingest"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

const keyUseInterval = time.Minute

// maxActiveKeys is per organization. Each key has a rate limit of its own, so
// without it an organization could raise its limit at will.
const maxActiveKeys = 20

// Ingestion lets other systems add leads with an API key.
type Ingestion struct{ LeadsConfig }

func NewIngestion(cfg LeadsConfig) *Ingestion { return &Ingestion{cfg} }

func (s *Ingestion) Keys(ctx context.Context, actor domain.Actor) ([]queries.ApiKey, error) {
	if err := actor.Require(domain.PermAPIKeysManage); err != nil {
		return nil, err
	}
	keys, err := s.Store.ListAPIKeys(ctx, actor.OrgID)
	if err != nil {
		return nil, fmt.Errorf("list api keys: %w", err)
	}
	return keys, nil
}

// CreatedKey is the only time the key and the signing secret leave the server.
type CreatedKey struct {
	queries.ApiKey
	Key           string
	SigningSecret string
}

func (s *Ingestion) CreateKey(ctx context.Context, actor domain.Actor, name string, requireSignature bool) (CreatedKey, error) {
	if err := actor.Require(domain.PermAPIKeysManage); err != nil {
		return CreatedKey{}, err
	}
	key, prefix, hash := auth.NewAPIKey()
	created := CreatedKey{Key: key}
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		role, err := lockMembers(ctx, q, actor)
		if err != nil {
			return err
		}
		if !role.Can(domain.PermAPIKeysManage) {
			return domain.ErrForbidden
		}
		active, err := q.CountActiveAPIKeys(ctx, actor.OrgID)
		if err != nil {
			return fmt.Errorf("count api keys: %w", err)
		}
		if active >= maxActiveKeys {
			return domain.ErrTooManyAPIKeys
		}
		created.ApiKey, err = q.CreateAPIKey(ctx, queries.CreateAPIKeyParams{
			OrgID: actor.OrgID, ID: domain.APIKeyID(s.NewID()), Name: strings.TrimSpace(name), KeyPrefix: prefix,
			KeyHash: hash, RequireSignature: requireSignature, CreatedBy: actor.UserID, CreatedAt: s.Now(),
		})
		if err != nil {
			return fmt.Errorf("create api key: %w", err)
		}
		return audit(ctx, q, actor, s.NewID(), s.Now(), "api_key.created", "api_key", uuid.UUID(created.ID),
			map[string]any{"prefix": prefix})
	})
	if err != nil {
		return CreatedKey{}, err
	}
	created.SigningSecret = s.Secret.SigningSecret(created.ID)
	return created, nil
}

func (s *Ingestion) RevokeKey(ctx context.Context, actor domain.Actor, id domain.APIKeyID) error {
	if err := actor.Require(domain.PermAPIKeysManage); err != nil {
		return err
	}
	return s.Store.InTx(ctx, func(q *queries.Queries) error {
		revoked, err := q.RevokeAPIKey(ctx, queries.RevokeAPIKeyParams{OrgID: actor.OrgID, ID: id, RevokedAt: s.Now()})
		if err != nil {
			return fmt.Errorf("revoke api key: %w", err)
		}
		if revoked == 0 {
			return domain.ErrNotFound
		}
		return audit(ctx, q, actor, s.NewID(), s.Now(), "api_key.revoked", "api_key", uuid.UUID(id), nil)
	})
}

// AuthenticateKey turns an API key into a KeyActor. CheckRequest has to follow
// before the actor may do anything.
func (s *Ingestion) AuthenticateKey(ctx context.Context, key string) (domain.KeyActor, error) {
	prefix, ok := auth.APIKeyPrefix(key)
	if !ok {
		return domain.KeyActor{}, domain.ErrUnauthenticated
	}
	stored, err := s.Store.GetAPIKeyByPrefix(ctx, prefix)
	if repo.IsNotFound(err) {
		return domain.KeyActor{}, domain.ErrUnauthenticated
	}
	if err != nil {
		return domain.KeyActor{}, fmt.Errorf("get api key: %w", err)
	}
	if !auth.APIKeyMatches(key, stored.KeyHash) || stored.RevokedAt != nil {
		return domain.KeyActor{}, domain.ErrUnauthenticated
	}
	return domain.KeyActor{OrgID: stored.OrgID, KeyID: stored.ID, RequireSignature: stored.RequireSignature}, nil
}

// CheckRequest verifies the signature whenever there is one, even if the key
// does not ask for it, and notes that the key was used.
func (s *Ingestion) CheckRequest(ctx context.Context, actor domain.KeyActor, req ingest.SignedRequest) error {
	now := s.Now()
	if req.Header != nil || actor.RequireSignature {
		if err := ingest.VerifySignature(req, s.Secret.SigningSecret(actor.KeyID), now); err != nil {
			return err
		}
	}
	err := s.Store.TouchAPIKey(ctx, queries.TouchAPIKeyParams{
		OrgID: actor.OrgID, ID: actor.KeyID, UsedAt: now, UnlessAfter: now.Add(-keyUseInterval),
	})
	if err != nil {
		return fmt.Errorf("touch api key: %w", err)
	}
	return nil
}

// IngestResult is stored for replays, so its JSON has to stay readable.
type IngestResult struct {
	// LeadIDs is in the order the leads were sent, null for a duplicate.
	LeadIDs []*uuid.UUID `json:"lead_ids"`
}

// Batch is one ingest request. Hash is that of the request body.
type Batch struct {
	IdempotencyKey string
	Hash           []byte
	Leads          []domain.LeadDraft
}

// Ingest stores the whole batch or nothing. The idempotency key is written in
// the same transaction, so there is no moment where a retry could add the leads
// a second time.
func (s *Ingestion) Ingest(ctx context.Context, actor domain.KeyActor, batch Batch) (result IngestResult, replayed bool, err error) {
	if actor == (domain.KeyActor{}) {
		return result, false, domain.ErrUnauthenticated
	}
	now := s.Now()
	err = s.Store.InTx(ctx, func(q *queries.Queries) error {
		claimed, err := q.ClaimIdempotencyKey(ctx, queries.ClaimIdempotencyKeyParams{
			OrgID: actor.OrgID, ApiKeyID: actor.KeyID, Key: batch.IdempotencyKey, RequestHash: batch.Hash, CreatedAt: now,
		})
		if err != nil {
			return fmt.Errorf("claim idempotency key: %w", err)
		}
		if claimed == 0 {
			replayed = true
			result, err = earlierResult(ctx, q, actor, batch)
			return err
		}

		in, err := openIntake(ctx, q, actor.OrgID, origin{byAPIKey, uuid.UUID(actor.KeyID)}, s.Secret, s.NewID)
		if err != nil {
			return err
		}
		leads := make([]newLead, len(batch.Leads))
		var wrong []domain.FieldError
		for i, draft := range batch.Leads {
			if draft.CreatedAt.IsZero() {
				draft.CreatedAt = now
			}
			lead, problems := in.fromDraft(draft, now)
			for _, p := range problems {
				p.Field = fmt.Sprintf("leads[%d].%s", i, p.Field)
				wrong = append(wrong, p)
			}
			leads[i] = lead
		}
		if len(wrong) > 0 {
			return &domain.ValidationError{Fields: wrong}
		}
		created, err := insertLeads(ctx, q, leads)
		if err != nil {
			return err
		}
		result.LeadIDs = make([]*uuid.UUID, len(leads))
		for i, isNew := range created {
			if isNew {
				id := uuid.UUID(leads[i].row.ID)
				result.LeadIDs[i] = &id
			}
		}
		return saveResult(ctx, q, actor, batch.IdempotencyKey, result)
	})
	return result, replayed, err
}

func earlierResult(ctx context.Context, q *queries.Queries, actor domain.KeyActor, batch Batch) (IngestResult, error) {
	var result IngestResult
	earlier, err := q.GetIdempotencyKey(ctx, queries.GetIdempotencyKeyParams{
		OrgID: actor.OrgID, ApiKeyID: actor.KeyID, Key: batch.IdempotencyKey,
	})
	if err != nil {
		return result, fmt.Errorf("get idempotency key: %w", err)
	}
	if !bytes.Equal(earlier.RequestHash, batch.Hash) {
		return result, domain.ErrIdempotencyKeyReused
	}
	if err := json.Unmarshal(earlier.ResponseBody, &result); err != nil {
		return result, fmt.Errorf("read earlier response: %w", err)
	}
	return result, nil
}

func saveResult(ctx context.Context, q *queries.Queries, actor domain.KeyActor, key string, result IngestResult) error {
	body, err := json.Marshal(result)
	if err != nil {
		return fmt.Errorf("write response: %w", err)
	}
	err = q.SaveIdempotentResponse(ctx, queries.SaveIdempotentResponseParams{
		OrgID: actor.OrgID, ApiKeyID: actor.KeyID, Key: key, ResponseBody: body,
	})
	if err != nil {
		return fmt.Errorf("save response: %w", err)
	}
	return nil
}
