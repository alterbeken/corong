# Who may do what

Every member of an organization has one role. Permissions are checked in the
service layer, by `Actor.Require`, before anything touches the database. The
matrix itself is `Role.Can` in `api/internal/domain/role.go`.

| Permission     | Endpoint           | owner | admin | viewer |
| -------------- | ------------------ | ----- | ----- | ------ |
| `org:read`     | `GET /me`          | yes   | yes   | yes    |
| `org:read`     | `GET /org`         | yes   | yes   | yes    |
| `org:update`   | `PATCH /org`       | yes   | yes   | no     |
| `members:read` | `GET /org/members` | yes   | yes   | no     |

Paths are below `/api/v1`. Viewers do not see the member list because it
contains email addresses.

Rules for the endpoints that change members and plans, which do not exist yet:

- An admin manages data, members and settings.
- Only an owner can change another owner or the plan.
- An organization always keeps at least one owner.

A role change applies from the next request on, because the role is read from
the database each time and is not part of the access token.

An ID that belongs to another organization gets a 404, the same as an ID that
does not exist. A 403 would confirm that it does.
