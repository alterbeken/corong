# 003. Leads, events and ingestion

Status: accepted, December 2026

## Context

Leads arrive from a form, from CSV files and from other systems that send them
over HTTP. The funnel, the response times and the conversion rates all depend on
when each lead reached each stage, so those times have to be right and stay
right.

## Decisions

**Events are the source of truth.** `lead_events` gets one row per stage change.
`leads` repeats the current stage, the first contact and
the closing time so that lists are fast. Both are written in one transaction, and
the columns come from `domain.LeadState.Move`, the only place that knows the
rules. An integration test works the columns out again from the events with SQL of
its own and compares.

**Stages only go forward.** A lead may skip stages, and won and lost are the end.
Moving back would leave two times for one stage, and every report would have to
pick one.

**A mistake is taken out, not corrected by another event.** At first a wrong click
could not be undone. The only way around it was to delete the lead and type it again,
which lost its history and moved it to today. Undoing removes the last event and works
the columns out again from the ones that are left. Correcting when a lead came in changes
the time of its first event. The audit log says who did it and what it was before, except
for a name or a phone number, which it never holds. So the events can stay what the
reports need: what happened, once.

**An estimate becomes revenue only if someone says so.** There is one column for the
value. Whoever wins a lead confirms the value or changes it, and leaving it empty
means that it is not known. The API refuses a win that says nothing about the value.
The move keeps the value from before, so undoing it brings the estimate back. Moves
from before this change did not, and leave the value they set. Two columns would be
clearer and need a migration.

**What people add to a lead is not an event.** The reason a lead was lost belongs to the event that
lost it, so undoing takes both away. A note is a row of its own, which is why it can be deleted
without touching the history the reports read. The follow-up day is a column of the lead: there is one
or none, and what it was before is of no use to anybody. A move clears a day that has come, and keeps
it in its event so that undoing brings it back.

**A CSV file has one time column per stage, not a stage column.** A stage without
a time cannot become an event without making up the time.

**Unknown source and partner names are errors.** Creating them on the fly would
turn every typo into a new source, and the comparison between sources is the
point of the product. The preview names what is missing, and the page links to where
it is added. Only the preview does: `import_jobs` never keeps what was in a file.

**A file can be imported again once all of its leads are deleted.** Rows without an
`external_id` can only be recognized by their file, so a file is refused as long as one
of its leads is left. The unique index on the hash decides between two uploads at once.
When none is left, the import before gets another hash, made of its own and its id, in
the same transaction as the new leads. The rest of it stays, so its page and its links
still work. What is lost: the old row alone no longer says which file it was. Whoever has
the file and the id can still work the hash out. The other ways were to delete the old
import, which breaks its links, or a column for it, which needs a migration. Deleting all leads of an
import at once is one transaction, and the import itself stays with its counts.

**An import runs inside the request.** Up to 20,000 rows and 4 MB, in one
transaction, with a dry run for the preview. `IMPORT_MAX_ROWS` changes the number of
rows. It was 50,000 at first, but on a busy laptop that came too close to the 50
seconds after which an import stops. A queue and a worker would need
progress, retries and cleanup. They come with the worker for scheduled jobs. Each
import holds a database connection until it is done, so two may run at a time in
one API process and the next one gets a 503 with `Retry-After`. The limit is for
all organizations together, because they share the connections. The price is that
one organization can use both places. A place is taken only once the file has
arrived, so a slow upload does not block a running import. Uploads have places of
their own, see [004](004-limits-and-headers.md).

**Ingestion is all or nothing and safe to repeat.** A batch has up to 500 leads.
The `Idempotency-Key` is stored in the same transaction as the leads, so a retry
gets the first answer back and never adds a lead twice. Leads are inserted in
the order of their `external_id`, otherwise two overlapping batches could wait
for each other.

**API keys are stored as a hash, signing secrets not at all.** A signing secret is
derived from `DATA_SECRET` and the key, so a copy of the database is not enough
to sign requests. The signature covers the time, the `Idempotency-Key` and the
body. Without the key in it, someone who saw a signed request could send the same
leads again under another key for five minutes. A key can be set to refuse
unsigned requests.

**Phone numbers are stored as a keyed hash.** That is enough to notice that two
leads have the same contact. The number itself is kept only if the organization
asks for it, and only for leads added after that.

## Consequences

- `DATA_SECRET` can never change without losing the link between old and new
  phone numbers and breaking every signing secret.
- Searching for part of a name reads the leads of the organization until a page
  is full. With 600,000 leads in one organization, a search with few or no matches
  took 0.7 to 3.9 seconds on my laptop. A trigram index would fix that and make
  imports slower. I will decide when an organization gets near that size.
- Every connection plans its queries anew (`plan_cache_mode`), because the plan
  Postgres caches for lists with optional filters was up to a few thousand times
  slower. That costs about a millisecond per query.
- Stored idempotency keys are never removed. Each API key has its own, so two
  senders can pick the same one. A sender that gets a new API key starts over.
