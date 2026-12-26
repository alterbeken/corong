# 009. Reports are counted when someone asks

Status: accepted, December 2026

## Context

A report can read the leads themselves, or a table with the numbers per day that a job
prepares. The usual advice is the second one. My target for p95 is 300 ms.

## Decision

**Every report reads `leads` and `lead_events`.** No table with sums, no materialized view,
no cache in the API.

- The numbers change backwards. A lead from March that is won in June changes March, because
  a report is about the leads that came in then ([analytics.md](../analytics.md)). A table of
  sums would have to be corrected at every step of every lead.
- Medians cannot be added up. The time to the first contact, one of the main figures, would
  still need the leads.
- Filters multiply the table: day, source, partner and timezone.
- A lead that was just added is in the next report. Nobody has to know how old the numbers are.

I made the queries faster with two indexes and by reading less, see
[performance.md](../performance.md).

## Consequences

- **The target is missed with many leads.** With a million of them and one reader who opens
  30 days, 90 days and 12 months in turn, p95 of all reports is 3.8 s, with ten readers 4.8 s.
  Single requests for 30 days stay below 300 ms.
- With the 50,000 leads of the demo it does not matter. All reports for four months took 0.05
  to 0.21 s each, with a tenth of a processor for the API and the database next to it.
- If an organization gets to several hundred thousand leads, I would first allow fewer parallel
  workers per query and fewer reports at once, then add sums per day for everything but the
  medians.
