# What is in the demo data

`cmd/seed` makes up two businesses with 18 months of leads. This page says what
I planted, so that a finding in the reports can be traced back to a decision and
is not an accident of the random numbers. The numbers live in
`api/internal/seed/profile.go`.

The same `-seed` and `-until` give the same leads: names, times, stages and
values. Only the IDs of the organizations, people, sources and partners differ
between runs. The default end of the history is today, so two runs on different
days differ.

A second run changes nothing. With `-replace` it deletes the two businesses and makes
them again, so that the history ends today. Each has an owner and a read-only account.
Outside dev these need two different passwords, `SEED_PASSWORD` and
`SEED_VIEWER_PASSWORD`.

## The businesses

|                           | Renovasi Rapi       | Biliar 88          |
| ------------------------- | ------------------- | ------------------ |
| Share of the leads        | 40%                 | 60%                |
| Partners are              | contractors         | branches           |
| Typical value             | Rp 18.5 million     | Rp 165,000         |
| Typical first reply       | 95 minutes          | 14 minutes         |
| Average time between stages | 6 days            | 5 hours            |
| Busy days                 | Monday, Tuesday     | Friday to Sunday   |
| Busy hours                | 9 to 11, 19 to 21   | 18 to 22           |

Leads grow by about a third over the 18 months. One lead in twelve comes from
someone who asked before, so the same phone number appears more than once.

## The findings

1. **Ads bring many leads and few customers.** Iklan Instagram and Iklan TikTok
   have about half the chance of winning that the website or map listing has.
2. **One partner answers slowly and loses more.** Bangun Selaras takes 5.5 times
   as long as usual for the first contact, Cabang Cimahi 3.5 times. Neither has a
   lower chance of winning by itself. They lose more only because they are slow.
3. **Speed pays.** The chance of winning is 1.3 times the normal one if the first
   contact comes within 15 minutes, and falls to 0.35 times after a day.
4. **A campaign that looks good until you count customers.** Ads at Renovasi Rapi
   brought five times as many leads for 24 days, 131 days before the end. At
   Biliar 88 it was six times for 16 days, 74 days before the end. The leads
   convert as badly as other leads from ads.
5. **Referrals are few and convert best.**

`TestPlantedFindings` checks findings 1 to 4 on 30,000 generated leads per
business.

## Somebody looks after these leads

A demo with leads that waited for a year would say more about the demo than about the app.

- Leads that nobody called are given up after 2 to 13 days, one in twenty of them after 14 to 40. So
  of 20,000 leads of Renovasi Rapi about 40 are new, and 3 or 4 of those older than 14 days.
- Every lost lead has a reason. It depends on how far the lead got: price is the most common one after
  an offer, and nobody turns down a price they never heard. One in five of those with "Lainnya" has no
  text.
- About two in three open leads that were contacted have a follow-up day: 45% of those that moved in
  the last 6 days and 85% of the others. Most are up to 14 days ahead, 7% are today and 5% one to four
  days late. With `-seed=1` it is 11 to 12% late at Biliar 88, which has only about 150 of them. One
  new lead in ten has a day too, always ahead.
- One contacted lead in eight has a note. The sentences are in `profile.go`, without names or
  numbers.
- These details have random numbers of their own, so who wins is the same as before they were added.
  More leads are lost and fewer are open, so something stands out earlier in a quarter that is running.

`TestTheDemoIsWellKept` checks this. What "Perlu dihubungi" has on the day of the seed and later, if
nobody touches the data, with `-until=2026-12-27`:

| Days after the seed | Renovasi Rapi: due, new, quiet | older than 30 days | Biliar 88: due, new, quiet | older than 30 days |
| --- | --- | --- | --- | --- |
| 0 | 55, 36, 44 | 4 | 26, 47, 17 | 2 |
| 7 | 247, 36, 231 | 6 | 94, 47, 62 | 4 |
| 14 | 444, 34, 220 | 19 | 157, 46, 57 | 10 |
| 30 | 444, 0, 0 | 273 | 157, 0, 0 | 113 |

After 30 days it looks like a business where nobody did anything for a month, which is true: every
promise is overdue by two weeks or more, and no lead came in. The reports still work, because they are
about the quarter. So the demo should be renewed every week or two, not only every month, see
[deploy.md](deploy.md#fresh-demo-data).

## What is not real

People, phone numbers and values are random. Phone numbers are only stored as a
keyed hash. Nine percent of the leads are lost without a contact. Values do not depend
on the source or partner, and nothing connects the two businesses.
