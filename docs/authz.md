# Who may do what

Every member of an organization has one role. Permissions are checked in the
service layer, by `Actor.Require`, before anything touches the database. The
matrix itself is `Role.Can` in `api/internal/domain/role.go`.

| Permission        | Endpoint                                               | owner | admin | viewer |
| ----------------- | ------------------------------------------------------ | ----- | ----- | ------ |
| `org:read`        | `GET /me`, `GET /org`, `GET /me/organizations`, `POST /auth/switch` | yes | yes | yes |
| `org:update`      | `PATCH /org`                                           | yes   | yes   | no     |
| `members:read`    | `GET /org/members`                                     | yes   | yes   | no     |
| `members:manage`  | `PATCH` and `DELETE /org/members/{member_id}`, everything below `/org/invites` | yes | not owners | no |
| `audit:read`      | `GET /org/audit-log`                                   | yes   | yes   | no     |
| `reference:read`  | `GET /sources`, `GET /partners`                        | yes   | yes   | yes    |
| `reference:write` | `POST` and `PATCH` on `/sources` and `/partners`       | yes   | yes   | no     |
| `leads:read`      | `GET /leads`, `GET /leads/{lead_id}`, `GET /leads/export.csv`, `GET /leads/to-contact`, `GET /leads/to-contact/counts` | yes   | yes   | yes    |
| `leads:write`     | `POST /leads`, `PATCH /leads/{lead_id}`, `POST /leads/{lead_id}/events`, `DELETE /leads/{lead_id}/events/{event_id}`, `PUT /leads/{lead_id}/follow-up`, `POST /leads/{lead_id}/notes`, `DELETE /leads/{lead_id}/notes/{note_id}` | yes | yes | no |
| `leads:delete`    | `DELETE /leads/{lead_id}`, `DELETE /imports/{import_id}/leads` | yes   | yes   | no     |
| `leads:import`    | everything below `/imports`                            | yes   | yes   | no     |
| `analytics:read`  | everything below `/analytics`                          | yes   | yes   | yes    |
| `phones:read`     | full phone numbers in leads, masked for everyone else  | yes   | yes   | no     |
| `api-keys:manage` | everything below `/org/api-keys`                       | yes   | yes   | no     |

Paths are below `/api/v1`. Viewers do not see the member list because it
contains email addresses.

`TestPostgresNobodyCanSpoilASharedViewer` calls every operation as a viewer whose account
is used by several people at once, as in a public demo, and checks that nothing changes
except the entry about an export. It does not cover what is shared in other ways: the places
for downloads, and the traffic of the server.

The WhatsApp button next to a lead follows `phones:read`: it opens a chat with the full number, so
viewers never have it. The web app decides that by the role, because a masked number is not an empty
one. It is not there either when the number was not stored. For the demo account the web app makes no
such link whatever its role is.

`has_phone` in the detail of a lead says to everyone, viewers too, that a number was given even if it
was not stored. It holds no digits.

Everyone who may read leads can narrow the list to those of one import with `import_id`. That says
which leads came in together. The history of each of them names the file anyway, and its counts and
errors stay below `/imports`.

Viewers cannot search by phone number either. They could otherwise work out a
masked number by trying. The exported file has the same masked numbers and the same
search as the list, and every export is in the audit log.

Everyone who may read a lead can read its notes, viewers too, also the start of the last one in
`GET /leads/to-contact`. So a note is no place for what an
accountant must not see. Owners and admins can delete any note, not only their own. The audit log says
that a note was deleted and of which lead, never what was in it. Adding one is only in the history of
the lead.

The demo account is a viewer. The web app shows it the buttons switched off, with one sentence why.
Other viewers do not see them at all.

`POST /ingest/leads` takes an API key instead of a session. A key can add leads
to its own organization and do nothing else, and a session cannot use that
endpoint.

Rules for members and invites, in `Role.MayAppoint` and `service/members.go`:

- An admin can invite, change and remove admins and viewers. Making someone an owner,
  and changing, removing or inviting an owner, takes an owner. The same goes for
  revoking the invite of an owner, or replacing it by inviting the address again.
- An organization always keeps at least one owner. A request that would leave none
  gets a 409, also if two of them arrive at the same moment.
- The role of whoever asks is read again once it is their turn, so an owner who was
  demoted a moment ago cannot demote someone in return.
- Open invites that their sender could not send anymore are revoked when the sender
  is removed or gets another role.
- People can leave or give up their own role through the API. The web app does not
  offer it.

No endpoint changes the plan yet. Only an owner will be able to.

`GET /me/organizations` and `POST /auth/switch` are about the person and not about
one organization. They only show and open organizations the person belongs to, and
anything else is a 404. Switching needs the refresh cookie too.

`POST /invites/{token}/accept` works without a session. The token says which
organization and which role, and the invite which email. A token that is unknown,
expired, used or revoked gives the same 404.

A role change applies from the next request on, because the role is read from
the database each time and is not part of the access token.

An ID that belongs to another organization is treated like an ID that does not
exist: a 404 in the path, a 422 in the body, and an empty list or a
report about no leads as a filter. A 403
would confirm that it exists.
