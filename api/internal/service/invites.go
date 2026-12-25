package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

const inviteDays = 7

// cleanupTimeout is for taking an invite back after its email failed.
const cleanupTimeout = 5 * time.Second

// Mailer returns once a mail server has taken the message. Its errors must not
// contain the recipient.
type Mailer interface {
	Send(ctx context.Context, to, subject, text string) error
}

type InvitesConfig struct {
	Store *repo.Store
	// Auth makes the accounts and sessions of people who accept.
	Auth   *Auth
	Mailer Mailer
	// NoMail means that Mailer has no server. Nothing is stored then.
	NoMail bool
	// AppURL is what the links start with.
	AppURL string
	// TakeRecipient counts an email to an address, whoever sends it, or returns a
	// RateLimitError.
	TakeRecipient func(email string) error
	Logger        *slog.Logger
	Now           func() time.Time
	NewID         func() uuid.UUID
}

type Invites struct{ InvitesConfig }

func NewInvites(cfg InvitesConfig) *Invites { return &Invites{cfg} }

func (s *Invites) List(ctx context.Context, actor domain.Actor) ([]queries.ListOpenInvitesRow, error) {
	if err := actor.Require(domain.PermMembersManage); err != nil {
		return nil, err
	}
	invites, err := s.Store.ListOpenInvites(ctx, actor.OrgID)
	if err != nil {
		return nil, fmt.Errorf("list invites: %w", err)
	}
	return invites, nil
}

// Create stores an invite and sends it. The token goes into the email and
// nowhere else, not even back to whoever sends the invite: having it is what
// proves that someone can read the mailbox.
func (s *Invites) Create(ctx context.Context, actor domain.Actor, email string, role domain.Role) (queries.ListOpenInvitesRow, error) {
	if err := actor.Require(domain.PermMembersManage); err != nil {
		return queries.ListOpenInvitesRow{}, err
	}
	if s.NoMail {
		return queries.ListOpenInvitesRow{}, domain.ErrNoMail
	}
	if !role.Valid() {
		return queries.ListOpenInvitesRow{}, unknownRole()
	}
	token, hash := auth.NewOpaqueToken()
	var invite queries.Invite
	var earlier *queries.Invite
	var sender queries.GetProfileRow
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		var err error
		if invite, earlier, err = s.store(ctx, q, actor, email, role, hash); err != nil {
			return err
		}
		sender, err = q.GetProfile(ctx, queries.GetProfileParams{OrgID: actor.OrgID, UserID: actor.UserID})
		if err != nil {
			return fmt.Errorf("get profile: %w", err)
		}
		return nil
	})
	if err != nil {
		return queries.ListOpenInvitesRow{}, err
	}

	// After the transaction, because a slow mail server would hold its connection
	// and its lock. From here on a closed tab must not leave an invite behind that
	// was never sent, so the rest happens in any case.
	ctx = context.WithoutCancel(ctx)
	subject, text := inviteMail(sender, role, s.AppURL+"/undangan#"+token)
	if err := s.Mailer.Send(ctx, invite.Email, subject, text); err != nil {
		s.Logger.ErrorContext(ctx, "invite not sent", slog.String("invite_id", invite.ID.String()), slog.Any("error", err))
		s.takeBack(ctx, actor, invite, earlier)
		return queries.ListOpenInvitesRow{}, domain.ErrMailNotSent
	}
	return queries.ListOpenInvitesRow{Invite: invite, SenderName: sender.DisplayName}, nil
}

// store returns the new invite and the earlier one for the same address, if there
// was one.
func (s *Invites) store(ctx context.Context, q *queries.Queries, actor domain.Actor, email string, role domain.Role, hash []byte) (invite queries.Invite, replaced *queries.Invite, err error) {
	actorRole, err := lockMembers(ctx, q, actor)
	if err != nil {
		return invite, nil, err
	}
	if !actorRole.MayAppoint(role) {
		return invite, nil, domain.ErrForbidden
	}
	isMember, err := q.IsMemberEmail(ctx, queries.IsMemberEmailParams{OrgID: actor.OrgID, Email: email})
	if err != nil {
		return invite, nil, fmt.Errorf("look for member: %w", err)
	}
	if isMember {
		return invite, nil, domain.Invalid("email", "already_member", "belongs to a member already")
	}
	earlier, err := q.GetOpenInviteByEmail(ctx, queries.GetOpenInviteByEmailParams{OrgID: actor.OrgID, Email: email})
	if err != nil && !repo.IsNotFound(err) {
		return invite, nil, fmt.Errorf("get earlier invite: %w", err)
	}
	if err == nil {
		if !actorRole.MayAppoint(earlier.Role) {
			return invite, nil, domain.ErrForbidden
		}
		if err := dropInvite(ctx, q, actor, s.NewID(), s.Now(), earlier.ID, earlier.Role, "replaced"); err != nil {
			return invite, nil, err
		}
		replaced = &earlier
	}

	if err := s.TakeRecipient(email); err != nil {
		return invite, nil, err
	}

	invite, err = q.CreateInvite(ctx, queries.CreateInviteParams{
		OrgID: actor.OrgID, ID: domain.InviteID(s.NewID()), Email: email, Role: role, TokenHash: hash,
		ExpiresAt: s.Now().AddDate(0, 0, inviteDays), InvitedBy: actor.UserID,
	})
	if err != nil {
		return invite, nil, fmt.Errorf("create invite: %w", err)
	}
	err = audit(ctx, q, actor, s.NewID(), s.Now(), "invite.created", "invite", uuid.UUID(invite.ID), map[string]any{"role": role})
	return invite, replaced, err
}

// takeBack removes an invite nobody will ever get, and brings back the earlier one
// it replaced, whose link has arrived. The new link may still arrive if the server
// took the message and only its answer was lost. It then leads to an invite that is
// not valid.
func (s *Invites) takeBack(ctx context.Context, actor domain.Actor, invite queries.Invite, earlier *queries.Invite) {
	ctx, cancel := context.WithTimeout(ctx, cleanupTimeout)
	defer cancel()
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		if _, err := q.LockOrganization(ctx, actor.OrgID); err != nil {
			return fmt.Errorf("lock organization: %w", err)
		}
		// Not found if it was accepted or replaced meanwhile. Then nothing comes back.
		if err := dropInvite(ctx, q, actor, s.NewID(), s.Now(), invite.ID, invite.Role, "not_sent"); err != nil {
			return err
		}
		if earlier == nil {
			return nil
		}
		_, err := q.CreateInvite(ctx, queries.CreateInviteParams{
			OrgID: earlier.OrgID, ID: earlier.ID, Email: earlier.Email, Role: earlier.Role, TokenHash: earlier.TokenHash,
			ExpiresAt: earlier.ExpiresAt, InvitedBy: earlier.InvitedBy,
		})
		if err != nil {
			return fmt.Errorf("restore invite: %w", err)
		}
		err = audit(ctx, q, actor, s.NewID(), s.Now(), "invite.restored", "invite", uuid.UUID(earlier.ID),
			map[string]any{"role": earlier.Role})
		if err != nil {
			return err
		}
		// Its sender may have been removed while the mail server was busy.
		return dropOrphanedInvites(ctx, q, actor, s.NewID, s.Now())
	})
	if err != nil && !errors.Is(err, domain.ErrNotFound) {
		s.Logger.ErrorContext(ctx, "unsent invite not removed", slog.String("invite_id", invite.ID.String()), slog.Any("error", err))
	}
}

func (s *Invites) Revoke(ctx context.Context, actor domain.Actor, id domain.InviteID) error {
	if err := actor.Require(domain.PermMembersManage); err != nil {
		return err
	}
	return s.Store.InTx(ctx, func(q *queries.Queries) error {
		actorRole, err := lockMembers(ctx, q, actor)
		if err != nil {
			return err
		}
		invite, err := q.GetOpenInvite(ctx, queries.GetOpenInviteParams{OrgID: actor.OrgID, ID: id})
		if repo.IsNotFound(err) {
			return domain.ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("get invite: %w", err)
		}
		if !actorRole.MayAppoint(invite.Role) {
			return domain.ErrForbidden
		}
		return dropInvite(ctx, q, actor, s.NewID(), s.Now(), invite.ID, invite.Role, "revoked")
	})
}

func dropInvite(ctx context.Context, q *queries.Queries, actor domain.Actor, entryID uuid.UUID, now time.Time, id domain.InviteID, role domain.Role, reason string) error {
	deleted, err := q.DeleteOpenInvite(ctx, queries.DeleteOpenInviteParams{OrgID: actor.OrgID, ID: id})
	if err != nil {
		return fmt.Errorf("delete invite: %w", err)
	}
	if deleted == 0 {
		return domain.ErrNotFound
	}
	return audit(ctx, q, actor, entryID, now, "invite.revoked", "invite", uuid.UUID(id),
		map[string]any{"role": role, "reason": reason})
}

// dropOrphanedInvites revokes what its sender could not send anymore. Otherwise an
// admin who is about to be removed could invite a second address of their own and
// come back.
func dropOrphanedInvites(ctx context.Context, q *queries.Queries, actor domain.Actor, newID func() uuid.UUID, now time.Time) error {
	invites, err := q.ListOpenInviteSenders(ctx, actor.OrgID)
	if err != nil {
		return fmt.Errorf("list invite senders: %w", err)
	}
	for _, i := range invites {
		if domain.Role(i.SenderRole).MayAppoint(i.Role) {
			continue
		}
		if err := dropInvite(ctx, q, actor, newID(), now, i.ID, i.Role, "sender"); err != nil {
			return err
		}
	}
	return nil
}

// Acceptance is how someone answers an invite. A signed-in Actor joins as
// themselves. Without one, a DisplayName and Password make a new account, and a
// Password alone is that of the account with the invited email. The second way
// does not go through the sign-in form, because an account that was removed from
// its last organization cannot sign in there.
type Acceptance struct {
	Token       string
	Actor       domain.Actor
	DisplayName *string
	Password    string
	Browser     Browser
}

func (s *Invites) Accept(ctx context.Context, a Acceptance) (IssuedTokens, error) {
	// The token is checked before a password is hashed, so a stranger cannot make
	// the API do that work.
	invite, err := s.Store.GetInviteByToken(ctx, queries.GetInviteByTokenParams{TokenHash: auth.HashOpaqueToken(a.Token), Now: s.Now()})
	if repo.IsNotFound(err) {
		return IssuedTokens{}, domain.ErrInviteInvalid
	}
	if err != nil {
		return IssuedTokens{}, fmt.Errorf("get invite: %w", err)
	}
	account, err := s.Store.GetUserByEmail(ctx, invite.Email)
	known := err == nil
	if err != nil && !repo.IsNotFound(err) {
		return IssuedTokens{}, fmt.Errorf("get user: %w", err)
	}

	if a.Actor.UserID != (domain.UserID{}) {
		if !known || account.ID != a.Actor.UserID {
			return IssuedTokens{}, domain.ErrInviteOtherEmail
		}
		return s.join(ctx, invite, account.ID, nil, func(q *queries.Queries, now time.Time) (IssuedTokens, error) {
			return s.Auth.moveSession(ctx, q, a.Actor, invite.OrgID, a.Browser, now)
		})
	}

	newSession := func(user domain.UserID) func(*queries.Queries, time.Time) (IssuedTokens, error) {
		return func(q *queries.Queries, now time.Time) (IssuedTokens, error) {
			if err := q.SetLastLogin(ctx, queries.SetLastLoginParams{ID: user, LastLoginAt: now}); err != nil {
				return IssuedTokens{}, fmt.Errorf("set last login: %w", err)
			}
			if err := endSession(ctx, q, a.Browser.PreviousToken, now); err != nil {
				return IssuedTokens{}, err
			}
			return s.Auth.startSession(ctx, q, invite.OrgID, user, a.Browser.UserAgent, now, now.Add(SessionTTL))
		}
	}
	if a.DisplayName != nil {
		if known {
			return IssuedTokens{}, domain.ErrEmailTaken
		}
		if err := auth.CheckPassword(a.Password, invite.Email); err != nil {
			return IssuedTokens{}, err
		}
		passwordHash, err := s.Auth.hashPassword(ctx, a.Password)
		if err != nil {
			return IssuedTokens{}, err
		}
		account = queries.User{
			ID: domain.UserID(s.NewID()), Email: invite.Email, PasswordHash: passwordHash, DisplayName: strings.TrimSpace(*a.DisplayName),
		}
		return s.join(ctx, invite, account.ID, &account, newSession(account.ID))
	}

	if a.Password == "" {
		return IssuedTokens{}, domain.Invalid("password", "required", "is required without an access token")
	}
	if !known {
		return IssuedTokens{}, domain.Invalid("display_name", "required", "is required, there is no account for this email yet")
	}
	match, err := s.Auth.verifyPassword(ctx, account.PasswordHash, a.Password)
	if err != nil {
		return IssuedTokens{}, fmt.Errorf("verify password: %w", err)
	}
	if !match {
		return IssuedTokens{}, domain.ErrInvalidCredentials
	}
	return s.join(ctx, invite, account.ID, nil, newSession(account.ID))
}

// join uses the invite up and adds the membership, together with the account if
// there is none yet.
func (s *Invites) join(ctx context.Context, invite queries.Invite, user domain.UserID, newAccount *queries.User,
	session func(*queries.Queries, time.Time) (IssuedTokens, error),
) (IssuedTokens, error) {
	now := s.Now()
	var issued IssuedTokens
	err := s.Store.InTx(ctx, func(q *queries.Queries) error {
		// The order is the same as for revoking and inviting, so they take turns.
		if _, err := q.LockOrganization(ctx, invite.OrgID); err != nil {
			return fmt.Errorf("lock organization: %w", err)
		}
		accepted, err := q.AcceptInvite(ctx, queries.AcceptInviteParams{OrgID: invite.OrgID, ID: invite.ID, Now: now})
		if err != nil {
			return fmt.Errorf("accept invite: %w", err)
		}
		if accepted == 0 {
			return domain.ErrInviteInvalid
		}
		if newAccount != nil {
			created, err := q.CreateUser(ctx, queries.CreateUserParams{
				ID: user, Email: newAccount.Email, PasswordHash: newAccount.PasswordHash, DisplayName: newAccount.DisplayName, CreatedAt: now,
			})
			if err != nil {
				return fmt.Errorf("create user: %w", err)
			}
			if created == 0 {
				return domain.ErrEmailTaken
			}
		}
		err = q.CreateMembership(ctx, queries.CreateMembershipParams{OrgID: invite.OrgID, UserID: user, Role: invite.Role, CreatedAt: now})
		if err != nil {
			return fmt.Errorf("create membership: %w", err)
		}
		member := domain.Actor{UserID: user, OrgID: invite.OrgID, Role: invite.Role}
		err = audit(ctx, q, member, s.NewID(), now, "invite.accepted", "invite", uuid.UUID(invite.ID), map[string]any{"role": invite.Role})
		if err != nil {
			return err
		}
		issued, err = session(q, now)
		return err
	})
	return issued, err
}

var roleNames = map[domain.Role]string{
	domain.RoleOwner: "pemilik", domain.RoleAdmin: "admin", domain.RoleViewer: "anggota yang hanya bisa melihat",
}

// nameInMail puts a space after everything that holds an address together. Mail
// programs make links out of plain text, and anyone can register an organization
// that is called like a website and have us send it to strangers.
func nameInMail(name string) string {
	var b strings.Builder
	apart := false
	for _, r := range name {
		if apart && !unicode.IsSpace(r) {
			b.WriteByte(' ')
		}
		b.WriteRune(r)
		// The last three are dots too in a domain name.
		apart = strings.ContainsRune(".:/@\u3002\uff0e\uff61", r)
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

func inviteMail(sender queries.GetProfileRow, role domain.Role, link string) (subject, text string) {
	orgName := nameInMail(sender.OrgName)
	subject = fmt.Sprintf("Undangan ke %s di Corong", orgName)
	text = fmt.Sprintf(`Halo,

%s mengundang Anda ke %s di Corong, sebagai %s.

Buka tautan ini untuk menerimanya:
%s

Tautannya berlaku %d hari dan hanya bisa dipakai sekali. Jangan diteruskan, karena siapa pun yang memegangnya bisa bergabung atas nama Anda.

Nama orang dan usaha di atas ditulis sendiri oleh pengirimnya. Kalau Anda tidak mengenalnya, abaikan saja email ini.
`, nameInMail(sender.DisplayName), orgName, roleNames[role], link, inviteDays)
	return subject, text
}
