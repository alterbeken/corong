// Package service holds the use cases. It checks permissions and owns
// transactions. Nothing in it knows about HTTP.
package service

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

// SessionTTL counts from the login. Refreshing does not extend it.
const SessionTTL = 30 * 24 * time.Hour

const slugAttempts = 5

type AuthConfig struct {
	Store  *repo.Store
	Tokens *auth.AccessTokens
	Logger *slog.Logger
	Now    func() time.Time
	NewID  func() uuid.UUID
}

type Auth struct {
	AuthConfig
	// Verified when the email is unknown, so that case takes as long as a wrong
	// password and response times do not reveal which emails exist.
	decoyHash string
}

func NewAuth(cfg AuthConfig) *Auth {
	return &Auth{AuthConfig: cfg, decoyHash: auth.HashPassword(rand.Text())}
}

type Registration struct {
	Email            string
	Password         string
	DisplayName      string
	OrganizationName string
	UserAgent        string
}

type IssuedTokens struct {
	AccessToken  string
	AccessTTL    time.Duration
	RefreshToken string
	SessionTTL   time.Duration
}

func (s *Auth) Register(ctx context.Context, r Registration) (IssuedTokens, error) {
	if err := auth.CheckPassword(r.Password, r.Email); err != nil {
		return IssuedTokens{}, err
	}
	// Hashing takes tens of milliseconds, so it happens before the transaction.
	passwordHash := auth.HashPassword(r.Password)

	now := s.Now()
	userID, orgID := domain.UserID(s.NewID()), domain.OrgID(s.NewID())
	var issued IssuedTokens
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		created, err := q.CreateUser(ctx, queries.CreateUserParams{
			ID:           userID,
			Email:        r.Email,
			PasswordHash: passwordHash,
			DisplayName:  strings.TrimSpace(r.DisplayName),
			CreatedAt:    now,
		})
		if err != nil {
			return fmt.Errorf("create user: %w", err)
		}
		if created == 0 {
			return domain.ErrEmailTaken
		}
		if err := createOrganization(ctx, q, orgID, strings.TrimSpace(r.OrganizationName), now); err != nil {
			return err
		}
		err = q.CreateMembership(ctx, queries.CreateMembershipParams{
			OrgID: orgID, UserID: userID, Role: domain.RoleOwner, CreatedAt: now,
		})
		if err != nil {
			return fmt.Errorf("create membership: %w", err)
		}
		issued, err = s.startSession(ctx, q, orgID, userID, r.UserAgent, now)
		return err
	})
	return issued, err
}

// createOrganization uses the plain slug if it is free, and otherwise adds a
// short random ending.
func createOrganization(ctx context.Context, q *queries.Queries, id domain.OrgID, name string, now time.Time) error {
	base := domain.Slugify(name)
	slug := base
	for range slugAttempts {
		created, err := q.CreateOrganization(ctx, queries.CreateOrganizationParams{
			ID: id, Name: name, Slug: slug, CreatedAt: now,
		})
		if err != nil {
			return fmt.Errorf("create organization: %w", err)
		}
		if created == 1 {
			return nil
		}
		slug = base + "-" + strings.ToLower(rand.Text()[:5])
	}
	return errors.New("create organization: no free slug")
}

func (s *Auth) Login(ctx context.Context, email, password, userAgent string) (IssuedTokens, error) {
	user, err := s.Store.GetUserByEmail(ctx, email)
	known := err == nil
	if err != nil && !repo.IsNotFound(err) {
		return IssuedTokens{}, fmt.Errorf("get user: %w", err)
	}

	hash := s.decoyHash
	if known {
		hash = user.PasswordHash
	}
	match, err := auth.VerifyPassword(hash, password)
	if err != nil {
		return IssuedTokens{}, fmt.Errorf("verify password: %w", err)
	}
	if !known || !match {
		return IssuedTokens{}, domain.ErrInvalidCredentials
	}

	now := s.Now()
	var issued IssuedTokens
	err = s.Store.InTx(ctx, func(q *queries.Queries) error {
		member, err := q.GetOldestMembership(ctx, user.ID)
		if repo.IsNotFound(err) {
			return domain.ErrNoOrganization
		}
		if err != nil {
			return fmt.Errorf("get membership: %w", err)
		}
		if err := q.SetLastLogin(ctx, queries.SetLastLoginParams{ID: user.ID, LastLoginAt: now}); err != nil {
			return fmt.Errorf("set last login: %w", err)
		}
		issued, err = s.startSession(ctx, q, member.OrgID, user.ID, userAgent, now)
		return err
	})
	return issued, err
}

func (s *Auth) startSession(ctx context.Context, q *queries.Queries, orgID domain.OrgID, userID domain.UserID, userAgent string, now time.Time) (IssuedTokens, error) {
	session := queries.Session{
		ID:        domain.SessionID(s.NewID()),
		OrgID:     orgID,
		UserID:    userID,
		ExpiresAt: now.Add(SessionTTL),
	}
	params := queries.CreateSessionParams{
		ID: session.ID, OrgID: orgID, UserID: userID, CreatedAt: now, ExpiresAt: session.ExpiresAt,
	}
	if userAgent != "" {
		params.UserAgent = &userAgent
	}
	if err := q.CreateSession(ctx, params); err != nil {
		return IssuedTokens{}, fmt.Errorf("create session: %w", err)
	}
	return s.issueTokens(ctx, q, session, now)
}

func (s *Auth) issueTokens(ctx context.Context, q *queries.Queries, session queries.Session, now time.Time) (IssuedTokens, error) {
	refresh, hash := auth.NewRefreshToken()
	err := q.CreateRefreshToken(ctx, queries.CreateRefreshTokenParams{
		ID: s.NewID(), SessionID: session.ID, TokenHash: hash, CreatedAt: now,
	})
	if err != nil {
		return IssuedTokens{}, fmt.Errorf("create refresh token: %w", err)
	}
	access, err := s.Tokens.Issue(auth.Subject{UserID: session.UserID, OrgID: session.OrgID, SessionID: session.ID})
	if err != nil {
		return IssuedTokens{}, err
	}
	return IssuedTokens{
		AccessToken:  access,
		AccessTTL:    auth.AccessTokenTTL,
		RefreshToken: refresh,
		SessionTTL:   session.ExpiresAt.Sub(now),
	}, nil
}
