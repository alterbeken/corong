# 005. Members, invites and email

Status: accepted, December 2026

## Context

Until now an organization had the one person who registered it. Others have to get
in without anyone sharing a password, and they have to be put out again. A mistake
here gives a stranger the leads of a business, or leaves a business without anyone
who can run it.

## Decisions

**An invite is a link in an email, and the link is the proof.** The token is 32
random bytes. The database has its SHA-256 hash, like for refresh tokens. It works
once, for 7 days, and only for the invited email. Whoever sends the invite does not
get the link, not even in the response of the API. Otherwise an admin could make an
account in the name of any address.

**The token is behind the `#` of the link.** Browsers do not send that part, so
opening the link puts it in no log of any server. Accepting it sends a request with
the token in its path. The API therefore logs the pattern of the route and never
the path, and `none` for an address that matches no route. A test looks for the
token in the logs, also with a mistyped address and with a failing database. A
proxy in front of the API that logs paths would still write it down, at the moment
the invite is used up. The Caddy in this repository does not, also not when the API
is down and it answers 502 itself.

**There are three ways to accept.** Whoever is signed in joins as themselves, if
the invite is for their email. Otherwise a name and a password make an account, and
a password alone signs in to the account that has the email. The last one does not
go through the sign-in page, because someone who was removed from their only
organization cannot sign in there.

**An invite that is revoked or replaced is deleted.** The audit log keeps that it
existed. Inviting the same address again replaces the earlier invite, so there is
never more than one link that works.

**An invite does not outlive the role of its sender.** When someone is removed or
gets a lower role, the open invites they could not send anymore are revoked.
Otherwise an admin who expects to be removed could invite a second address of their
own and come back. The invite itself says who sent it, in `invited_by`. Until phase 5c
only the audit log did, and access should not depend on a log.

**An invite that cannot be sent does not exist.** The email goes out after the
transaction, because a slow mail server would otherwise hold a database connection
and the lock on the organization. If it fails, the invite is taken back, an earlier
one that it replaced is valid again, and the answer is a 503. Outside dev the API does not
start without a mail server while registration is open, and only sends over STARTTLS. With
registration closed it may go without one, and inviting someone is a 409. Sending uses `net/smtp` from the standard library, which is
enough for one short text. Errors in the log have the code of the mail server and
not its text, because that often repeats the address.

**An admin manages admins and viewers, only an owner manages owners.** That covers
roles, removals and invites. Without it an admin could make themselves an owner in
two steps.

**The email cannot carry someone else's message.** Anyone can register an
organization that is called like a website and invite strangers. Names in the email
get a space after every dot, colon, slash and `@`, so that mail programs do not make
a link of them. The address of the sender is not in it, because nobody has checked
that it is theirs.

**Changes to members take turns.** Each one first locks the row of the
organization, then reads the role of whoever asks again, and counts the owners at
the end. Two owners who leave at the same moment would otherwise both see the other
one. The lock does not hold up adding leads.

**A session still belongs to one organization.** Switching revokes it and starts
one in the other organization, which ends when the old one would have. The session
stays the one place that says whose data a request is about, and no request names
an organization. Joining with an invite while signed in works the same way. Both
need the refresh cookie as well as the access token. With the access token alone, a
stolen one could be traded for a session that lasts for weeks instead of 15
minutes.

**Audit entries have no contact data.** They hold IDs, roles and settings. The list
looks up the name of a member or a key and the email of an invite when it is read,
so an invite that was deleted has none anymore.

## Consequences

- The page behind the link cannot say which organization it is for before someone
  accepts. The email says it.
- All tabs of a browser share one session, so switching in one switches all.
- API keys belong to the organization. Those made by someone who was removed keep
  working, and the question before a removal says so.
- One person and one IP address can send 10 invites a minute (`RATE_LIMIT_INVITE`),
  and one recipient gets at most 5 an hour from everyone together. Nothing limits
  the invites of a day, and accounts do not have to confirm their email. So someone
  can still send unwanted mail to many addresses. That has to change before anyone
  can register on the internet.
- The limit per recipient lets someone use it up on purpose. An invite to that
  address then has to wait, up to 12 minutes for the next one.
- If the mail server takes the message but its answer is lost, the person gets a
  link that does not work and has to be invited again.
- If an invite is replaced twice, or its sender is removed, exactly while an email
  fails, the one that had arrived does not come back. The person has to be invited
  again. Nobody gets in who should not.
- The API sends while the request waits, 10 seconds at most. There is no queue and
  no second try.
- The link alone is not enough to get into an account that exists. It asks for the
  password or a session of that account.
