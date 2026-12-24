# Who may do what

Every member of an organization has one role. Permissions are checked in the
service layer, by `Actor.Require`, before anything touches the database. The
matrix itself is `Role.Can` in `api/internal/domain/role.go`.

| Permission        | Endpoint                                               | owner | admin | viewer |
| ----------------- | ------------------------------------------------------ | ----- | ----- | ------ |
| `org:read`        | `GET /me`, `GET /org`                                  | yes   | yes   | yes    |
| `org:update`      | `PATCH /org`                                           | yes   | yes   | no     |
| `members:read`    | `GET /org/members`                                     | yes   | yes   | no     |
| `reference:read`  | `GET /sources`, `GET /partners`                        | yes   | yes   | yes    |
| `reference:write` | `POST` and `PATCH` on `/sources` and `/partners`       | yes   | yes   | no     |
| `leads:read`      | `GET /leads`, `GET /leads/{lead_id}`                   | yes   | yes   | yes    |
| `leads:write`     | `POST /leads`, `POST /leads/{lead_id}/events`          | yes   | yes   | no     |
| `leads:delete`    | `DELETE /leads/{lead_id}`                              | yes   | yes   | no     |
| `leads:import`    | everything below `/imports`                            | yes   | yes   | no     |
| `analytics:read`  | everything below `/analytics`                          | yes   | yes   | yes    |
| `phones:read`     | full phone numbers in leads, masked for everyone else  | yes   | yes   | no     |
| `api-keys:manage` | everything below `/org/api-keys`                       | yes   | yes   | no     |

Paths are below `/api/v1`. Viewers do not see the member list because it
contains email addresses.

Viewers cannot search by phone number either. They could otherwise work out a
masked number by trying.

`POST /ingest/leads` takes an API key instead of a session. A key can add leads
to its own organization and do nothing else, and a session cannot use that
endpoint.

Rules for the endpoints that change members and plans, which do not exist yet:

- An admin manages data, members and settings.
- Only an owner can change another owner or the plan.
- An organization always keeps at least one owner.

A role change applies from the next request on, because the role is read from
the database each time and is not part of the access token.

An ID that belongs to another organization is treated like an ID that does not
exist: a 404 in the path, a 422 in the body, and an empty list or a
report about no leads as a filter. A 403
would confirm that it exists.
