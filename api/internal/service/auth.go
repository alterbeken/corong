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

// Refresh and logout finish even if the client goes away, within this limit.
const revokeTimeout = 5 * time.Second

// HashWait is how long a sign-in may wait for its turn to hash a password.
const HashWait = 5 * time.Second

// The values the check on sessions.revoke_reason allows.
const (
	revokedByLogout = "logout"
	revokedForReuse = "token_reuse"
)

type AuthConfig struct {
	Store  *repo.Store
	Tokens *auth.AccessTokens
	Logger *slog.Logger
	Now    func() time.Time
	NewID  func() uuid.UUID
	// MaxHashes is how many passwords may be hashed at the same time.
	MaxHashes int
	// HashWait is HashWait except in tests.
	HashWait time.Duration

	RegistrationClosed bool
}

type Auth struct {
	AuthConfig
	// Full when no more passwords may be hashed.
	hashing chan struct{}
	// Verified when the email is unknown, so that case takes as long as a wrong
	// password and response times do not reveal which emails exist.
	decoyHash string
}

func NewAuth(cfg AuthConfig) *Auth {
	return &Auth{AuthConfig: cfg, hashing: make(chan struct{}, cfg.MaxHashes), decoyHash: auth.HashPassword(rand.Text())}
}

// startHashing waits for a place. Every hash takes 19 MiB and a processor core
// for a moment, so without a limit a burst of sign-ins could use up both.
func (s *Auth) startHashing(ctx context.Context) (done func(), err error) {
	timeout := time.NewTimer(s.HashWait)
	defer timeout.Stop()
	select {
	case s.hashing <- struct{}{}:
		return func() { <-s.hashing }, nil
	case <-timeout.C:
	case <-ctx.Done():
	}
	return nil, domain.ErrTooManySignIns
}

func (s *Auth) hashPassword(ctx context.Context, password string) (string, error) {
	done, err := s.startHashing(ctx)
	if err != nil {
		return "", err
	}
	defer done()
	return auth.HashPassword(password), nil
}

func (s *Auth) verifyPassword(ctx context.Context, hash, password string) (bool, error) {
	done, err := s.startHashing(ctx)
	if err != nil {
		return false, err
	}
	defer done()
	return auth.VerifyPassword(hash, password)
}

type Registration struct {
	Email            string
	Password         string
	DisplayName      string
	OrganizationName string
	UserAgent        string
	// PreviousToken is the refresh token the browser still held, if any.
	PreviousToken string
}

type Credentials struct {
	Email         string
	Password      string
	UserAgent     string
	PreviousToken string
}

type IssuedTokens struct {
	AccessToken  string
	AccessTTL    time.Duration
	RefreshToken string
	SessionTTL   time.Duration
}

func (s *Auth) Register(ctx context.Context, r Registration) (IssuedTokens, error) {
	if s.RegistrationClosed {
		return IssuedTokens{}, domain.ErrRegistrationClosed
	}
	if err := auth.CheckPassword(r.Password, r.Email); err != nil {
		return IssuedTokens{}, err
	}
	// Hashing takes tens of milliseconds, so it happens before the transaction.
	passwordHash, err := s.hashPassword(ctx, r.Password)
	if err != nil {
		return IssuedTokens{}, err
	}

	now := s.Now()
	userID, orgID := domain.UserID(s.NewID()), domain.OrgID(s.NewID())
	var issued IssuedTokens
	err = s.Store.InTx(ctx, func(q *queries.Queries) error {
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
		if err := endSession(ctx, q, r.PreviousToken, now); err != nil {
			return err
		}
		issued, err = s.startSession(ctx, q, orgID, userID, r.UserAgent, now, now.Add(SessionTTL))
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

func (s *Auth) Login(ctx context.Context, c Credentials) (IssuedTokens, error) {
	user, err := s.Store.GetUserByEmail(ctx, c.Email)
	known := err == nil
	if err != nil && !repo.IsNotFound(err) {
		return IssuedTokens{}, fmt.Errorf("get user: %w", err)
	}

	hash := s.decoyHash
	if known {
		hash = user.PasswordHash
	}
	match, err := s.verifyPassword(ctx, hash, c.Password)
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
		if err := endSession(ctx, q, c.PreviousToken, now); err != nil {
			return err
		}
		issued, err = s.startSession(ctx, q, member.OrgID, user.ID, c.UserAgent, now, now.Add(SessionTTL))
		return err
	})
	return issued, err
}

// Refresh replaces a refresh token with a new one. A token that was already
// used means two parties hold copies of it, so the session ends for both.
func (s *Auth) Refresh(ctx context.Context, token string) (IssuedTokens, queries.GetProfileRow, error) {
	ctx, cancel := detach(ctx)
	defer cancel()

	hash := auth.HashOpaqueToken(token)
	now := s.Now()
	var issued IssuedTokens
	var profile queries.GetProfileRow
	var reused *queries.Session
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		session, err := q.LockSessionByToken(ctx, hash)
		if repo.IsNotFound(err) {
			return domain.ErrUnauthenticated
		}
		if err != nil {
			return fmt.Errorf("lock session: %w", err)
		}
		if session.RevokedAt != nil || !now.Before(session.ExpiresAt) {
			return domain.ErrUnauthenticated
		}

		current, err := q.GetRefreshToken(ctx, hash)
		if err != nil {
			return fmt.Errorf("get refresh token: %w", err)
		}
		if current.UsedAt != nil {
			// Returns nil on purpose: the revocation has to be committed.
			reused = &session
			return revoke(ctx, q, session, revokedForReuse, now)
		}

		if err := q.MarkRefreshTokenUsed(ctx, queries.MarkRefreshTokenUsedParams{ID: current.ID, UsedAt: now}); err != nil {
			return fmt.Errorf("mark refresh token used: %w", err)
		}
		// The token proves who it is, and everyone may see their own profile.
		profile, err = q.GetProfile(ctx, queries.GetProfileParams{OrgID: session.OrgID, UserID: session.UserID})
		if err != nil {
			return fmt.Errorf("get profile: %w", err)
		}
		issued, err = s.issueTokens(ctx, q, session, now)
		return err
	})
	if err != nil {
		return IssuedTokens{}, queries.GetProfileRow{}, err
	}
	if reused != nil {
		s.Logger.WarnContext(ctx, "refresh token reused, session revoked",
			slog.String("session_id", reused.ID.String()),
			slog.String("user_id", reused.UserID.String()),
		)
		return IssuedTokens{}, queries.GetProfileRow{}, domain.ErrUnauthenticated
	}
	return issued, profile, nil
}

// Authenticate turns an access token into an Actor. The token only says which
// session it belongs to. Whether that session is still valid, and with which
// role, comes from the database.
func (s *Auth) Authenticate(ctx context.Context, accessToken string) (domain.Actor, error) {
	subject, err := s.Tokens.Verify(accessToken)
	if err != nil {
		return domain.Actor{}, domain.ErrUnauthenticated
	}
	role, err := s.Store.GetActiveRole(ctx, queries.GetActiveRoleParams{
		SessionID: subject.SessionID, OrgID: subject.OrgID, UserID: subject.UserID, Now: s.Now(),
	})
	if repo.IsNotFound(err) {
		return domain.Actor{}, domain.ErrUnauthenticated
	}
	if err != nil {
		return domain.Actor{}, fmt.Errorf("get active role: %w", err)
	}
	return domain.Actor{UserID: subject.UserID, OrgID: subject.OrgID, SessionID: subject.SessionID, Role: role}, nil
}

func (s *Auth) Profile(ctx context.Context, actor domain.Actor) (queries.GetProfileRow, error) {
	if err := actor.Require(domain.PermOrgRead); err != nil {
		return queries.GetProfileRow{}, err
	}
	p, err := s.Store.GetProfile(ctx, queries.GetProfileParams{OrgID: actor.OrgID, UserID: actor.UserID})
	if repo.IsNotFound(err) {
		return p, domain.ErrUnauthenticated
	}
	if err != nil {
		return p, fmt.Errorf("get profile: %w", err)
	}
	return p, nil
}

// Organizations lists every organization of the person, not only the one of the
// session.
func (s *Auth) Organizations(ctx context.Context, actor domain.Actor) ([]queries.ListOrganizationsOfUserRow, error) {
	if err := actor.Require(domain.PermOrgRead); err != nil {
		return nil, err
	}
	orgs, err := s.Store.ListOrganizationsOfUser(ctx, actor.UserID)
	if err != nil {
		return nil, fmt.Errorf("list organizations of user: %w", err)
	}
	return orgs, nil
}

// Browser is what the browser sent along, apart from the access token.
type Browser struct {
	UserAgent string
	// PreviousToken is the refresh token it still held, if any.
	PreviousToken string
}

// Switch continues in another organization of the same person. The one of the
// session is refused: moving there would lock the session before the membership,
// and removing that member locks them the other way round.
func (s *Auth) Switch(ctx context.Context, actor domain.Actor, to domain.OrgID, b Browser) (IssuedTokens, error) {
	if err := actor.Require(domain.PermOrgRead); err != nil {
		return IssuedTokens{}, err
	}
	if to == actor.OrgID {
		return IssuedTokens{}, domain.Invalid("organization_id", "current_organization", "is the organization of this session already")
	}
	var issued IssuedTokens
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		var err error
		issued, err = s.moveSession(ctx, q, actor, to, b, s.Now())
		return err
	})
	// The database only takes a session for a member.
	if repo.Violates(err, "sessions_org_id_user_id_fkey") {
		return IssuedTokens{}, domain.ErrNotFound
	}
	return issued, err
}

// moveSession replaces the session of the actor with one in another
// organization. That one ends when the old one would have, or switching back and
// forth would keep someone signed in for good. It takes the refresh token of the
// session as well, or a stolen access token could be traded for a session that
// lasts for weeks.
func (s *Auth) moveSession(ctx context.Context, q *queries.Queries, actor domain.Actor, to domain.OrgID, b Browser, now time.Time) (IssuedTokens, error) {
	current, err := q.LockActiveSession(ctx, queries.LockActiveSessionParams{
		ID: actor.SessionID, OrgID: actor.OrgID, UserID: actor.UserID, Now: now,
	})
	if repo.IsNotFound(err) {
		return IssuedTokens{}, domain.ErrUnauthenticated
	}
	if err != nil {
		return IssuedTokens{}, fmt.Errorf("lock session: %w", err)
	}
	token, err := q.GetRefreshToken(ctx, auth.HashOpaqueToken(b.PreviousToken))
	if err != nil && !repo.IsNotFound(err) {
		return IssuedTokens{}, fmt.Errorf("get refresh token: %w", err)
	}
	if err != nil || token.SessionID != current.ID || token.UsedAt != nil {
		return IssuedTokens{}, domain.ErrUnauthenticated
	}
	if err := revoke(ctx, q, current, revokedByLogout, now); err != nil {
		return IssuedTokens{}, err
	}
	return s.startSession(ctx, q, to, actor.UserID, b.UserAgent, now, current.ExpiresAt)
}

// Logout revokes the session behind the token. An unknown token or an already
// revoked session is fine, the user is signed out either way.
func (s *Auth) Logout(ctx context.Context, token string) error {
	ctx, cancel := detach(ctx)
	defer cancel()

	return s.Store.InTx(ctx, func(q *queries.Queries) error {
		return endSession(ctx, q, token, s.Now())
	})
}

// endSession signs out the browser that holds token. Signing in calls it too:
// the new cookie replaces the old one, so nobody would ever present the old
// token again, and a stolen copy of it would go unnoticed.
func endSession(ctx context.Context, q *queries.Queries, token string, now time.Time) error {
	if token == "" {
		return nil
	}
	session, err := q.LockSessionByToken(ctx, auth.HashOpaqueToken(token))
	if repo.IsNotFound(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("lock session: %w", err)
	}
	return revoke(ctx, q, session, revokedByLogout, now)
}

// detach keeps a closed tab from rolling back a revocation. Someone who signs
// out on a shared computer and closes the browser must really be signed out.
func detach(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(ctx), revokeTimeout)
}

func revoke(ctx context.Context, q *queries.Queries, session queries.Session, reason string, now time.Time) error {
	err := q.RevokeSession(ctx, queries.RevokeSessionParams{
		ID: session.ID, OrgID: session.OrgID, RevokeReason: reason, RevokedAt: now,
	})
	if err != nil {
		return fmt.Errorf("revoke session: %w", err)
	}
	return nil
}

func (s *Auth) startSession(ctx context.Context, q *queries.Queries, orgID domain.OrgID, userID domain.UserID, userAgent string, now, expires time.Time) (IssuedTokens, error) {
	session := queries.Session{
		ID:        domain.SessionID(s.NewID()),
		OrgID:     orgID,
		UserID:    userID,
		ExpiresAt: expires,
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
	refresh, hash := auth.NewOpaqueToken()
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
