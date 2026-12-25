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

## What is not real

People, phone numbers and values are random. Phone numbers are only stored as a
keyed hash. Nine percent of the leads are never contacted. Values do not depend
on the source or partner, and nothing connects the two businesses.
