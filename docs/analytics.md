# How the reports count

The reports are below `/api/v1/analytics`. The queries are in
`api/db/queries/analytics.sql`, and the tests in
`api/internal/http/handler/analytics_integration_test.go` check every number
against 14 leads that can be counted by hand.

## Which leads a report is about

A report is about the leads that **came in** from `from` to `to`, both days
included, as those leads are now. A lead that came in on 9 March and was won on
2 April belongs to March, and so does its revenue. This is not the revenue of the
deals closed in March. The one exception is `won_in_period`, see below.

I count this way so that all numbers of a report are about the same leads: the
funnel, the win rate and the revenue add up. The price is that a recent period
looks worse than it will in the end, because many of its leads are still open.
That also holds for the comparison with the previous period, whose leads have had
more time.

- Days, weeks and hours are those of the organization's timezone. Weeks start on
  Monday.
- `source_id` and `partner_id` narrow the report down. An ID from another
  organization gives a report about no leads.
- `compare=previous` adds the same numbers for as many days right before `from`. The pages use
  quarters, see [the period](#the-period), but the API takes any two days.
- A period has at most 731 days. A quarter never gets near that.
- A rate is a fraction of 1. It is `null` when there is nothing to divide by,
  because 0 would say that nothing succeeded.
- Every time is the one that was given for it: in the form, in the CSV file or by the
  system that sent the lead. Without one it is the moment of typing. Someone who
  writes down yesterday's calls in the evening and gives no times therefore gets
  short waits and leads on the wrong day.
- Correcting a lead or undoing its last move changes the reports as if it had been
  right from the start, also those of periods that are over.

## The numbers

| Number | What is counted | What is not |
| --- | --- | --- |
| Leads | Every lead that came in during the period | Deleted leads |
| Contacted | Leads with a first contact, also if they were lost later | Leads lost without one |
| Qualified | Leads that got to qualified or further, also if they were lost later | Leads lost before that |
| Won, lost | Leads that are in that stage now | |
| Win rate | Won / all leads | |
| Closed win rate | Won / (won + lost) | Leads that are still open |
| Revenue | The value of won leads. The form suggests the estimate, and whoever wins the lead confirms or changes it | Won leads without a known value. `won_without_value` says how many there are |
| Median time to contact | Contacted leads | Leads nobody has contacted |

### What was won in the period

`won_in_period` of the overview is about other leads than the rest of the report: those that are won
now and were won from `from` to `to`, whenever they came in. It has their number, their value and how
many have no value. It answers "how much did I sell this quarter", which the revenue does not. It is
the agreed value on the day somebody won the lead, not money that was paid. It follows source and
partner, and the timezone of the organization, like everything else.

### Why there are two win rates

The plain win rate counts every open lead as not won. Two weeks into a month most
leads are still open, so it is low however well things go, and it keeps rising
for weeks after the period is over.

The closed win rate only looks at leads that have an outcome, so open leads do
not pull it down. It has a weakness of its own: if leads are lost faster than
they are won, or the other way round, the first outcomes of a new period are not
typical for the rest. It is `null` until the first lead is won or lost.

The pages show the plain one, "Menang", with the counts below it: "41 dari 512". Only Ringkasan
has the closed one too, as a small line "Dari yang sudah selesai", without a change: next to
each other the two could go in opposite directions, one green and one red. When they are far
apart, many leads are still open.

### Time to contact

This is the time from when the lead came in to the first stage after new, other
than lost. It is the same as "Kontak pertama" on the lead pages. Skipping to a
later stage counts as contact, because nobody qualifies or wins a lead without
talking to them. Losing one does not, so whoever loses a new lead is asked whether
someone talked to it. If so, it is contacted and lost at the same moment, and counts as
contacted in every report. When the first contact was earlier than that, moving the
lead to contacted first gives a better time.

In a CSV file a lead with `lost_at` and no `contacted_at` counts as not contacted. A date
without a time of day is read as midnight, which makes waits and busy hours wrong. The
preview says how many rows have one.

Leads that were won before the value had to be confirmed may still carry an estimate as
their value.

A lead nobody contacted has no time to contact. It is left out of the median instead of
counting as zero or as a very long wait. A partner who answers three leads quickly and ignores
thirty therefore has a good median, so the response time report has `not_contacted` and the
breakdown has `contacted`. The pages call the median "Biasanya dihubungi dalam" and write next
to it, on Respons and for every partner, how many leads it is made of and how many are missing.
It is interpolated: between 30 and 120 minutes the median is 75. The API also has the p90, which
no page shows.

## The reports

**Funnel.** `reached` counts the leads that got at least that far. The leads that
got no further are either lost (`lost_here`) or still in that stage
(`open_here`), so `reached` minus those two is `reached` of the next stage.

**Timeseries.** One number of the overview per day, week or month. Every bucket
of the period is there, also without leads. The first and last one are cut to the
period, so a first week that starts on a Thursday is shorter and lower.

**Breakdown.** The main numbers of the overview per source or partner. Sources and partners without
leads in the period are left out. Leads without a partner are one item with a
`null` id. `share` is the part of the leads in the report, after the filters.

**Response time.** Leads grouped by their time to contact: up to 5 minutes, 15
minutes, 1 hour, 4 hours, 24 hours, and longer, each with how many were won and lost. A lead
that waited exactly 4 hours is in the group that starts at 4 hours. A higher win rate among
quick answers does not prove that being quick is the reason.

**Heatmap.** Leads by weekday and hour of arrival, always 168 cells. When the
clocks go back, one hour happens twice and both are counted in the same cell.

**Cohorts.** The leads of one week, and how many were won within 7, 14 and 30
days. A day is 24 hours counted from when each lead came in. `count` is the
number so far. `share` stays `null` until the last moment of the week is that many
days ago, because a young week would look worse than it is.

**Lost reasons.** The lost leads of the report by why they were lost, together as many as `lost` of
the overview. A reason belongs to the move to lost, so undoing that move takes it away. `none` is a
lead without one: lost before there were reasons, through the API or a file that did not say it, or
with the reason taken out again.
Each number opens the list of exactly those leads.

## The period

A period on the pages is a quarter, or some days of one. The rules are the same for every report,
"Menang per minggu masuk" included. The list of leads can be narrowed to the same periods, but
opens with every lead: who is waiting or is looked for may have come in long ago.

| Quarter | First day | Last day | Days |
| --- | --- | --- | --- |
| Q1 | 1 January | 31 March | 90, in a leap year 91 |
| Q2 | 1 April | 30 June | 91 |
| Q3 | 1 July | 30 September | 92 |
| Q4 | 1 October | 31 December | 92 |

- **Today** is the day on the clock of the organization, not of the browser. At 17:00 UTC on 31
  December it is 1 January in Jakarta, and still 31 December in New York.
- **The usual quarter** is the one today is in. On its days 1 to 14 it is the quarter before,
  because a few days say little. On 14 January that is Q4, on 15 January Q1.
- **A quarter that is not over** ends today, today included. Days to come would count as days
  without leads. Quarters that have not begun cannot be picked.
- **Narrowed dates** lie within one quarter and not after today, and may be a single day.
- **Years** go from the one of the oldest lead to this one. The year of the period that is shown is
  always there too. Another year keeps the quarter, or takes the newest one that has begun.

What the address says:

| Address | Shown |
| --- | --- |
| No dates | On reports the usual quarter. Another one after day 14, so this address is not for keeping. On the list every lead |
| `from` and `to` | These days, both included. If `to` is after today, until today |
| Only `from` | Until today |
| `to` before `from`, `from` after today, a day that does not exist or is before 2000 | The same as without dates, and a notice that says so |
| Only `to`, or more than 731 days until the last one shown | The list shows them, as before. Reports show the usual quarter and the notice |
| `period=all` | From an older address of the list. Ignored |

- Picking a quarter writes both dates, also for the usual one, with its last day as `to`. For the
  quarter that is running the same address has a day more tomorrow. Narrowed dates are written as
  picked and stay the same days.
- The quarter that is shown as picked is the one both days are in, after `to` was cut at today. It
  is narrowed if the days are not all of that quarter so far. Dates across quarters, from an older
  address, show the dates and no quarter.
- On days 1 to 14 a report without a lead links to the new quarter: whoever started on 3 January
  has no leads in Q4.

## When two periods can be compared

Every period is compared with **as many days right before it**, also a whole quarter, and not with
the quarter before by name. Q1 2027 has 90 days and Q4 2026 has 92: with the same number of leads
every day, Q1 would be 2.2% lower for no reason, and a quarter that is running would be compared
with a whole one. The price is that the number before is not always the one on the page of that
quarter. Q1 2027 is compared with 3 October to 31 December, two days less than Q4. "Cara menghitung"
therefore gives the dates. The comparison knows nothing about seasons: a change may be one that comes
back every year, such as around Lebaran.

| Figure | Not compared | No color |
| --- | --- | --- |
| Number of leads | | Today is in the period, because the day is not over |
| Time to contact | | It got shorter, but a smaller share of the leads was contacted |
| Win rate, revenue | Until 30 days after the last day of the period, and while more than half of its leads are open | |
| Win rate, revenue of a source or partner | The same, decided for each row, and if it had fewer than 50 leads now or before | |

**Not at all if the period before was only partly recorded.** If the first lead of the business came
in after the first day of the period before, that period has the numbers of a few days, and next to
them everything seems to have grown by 2,360%. Then no figure, table or chart has the period before,
its key included. Ringkasan and Asal prospek say so in their sentence, "Belum dibandingkan dengan
periode sebelumnya, karena prospek pertama baru masuk 14 Okt 2026.", and "Cara menghitung" gives the
dates. The rule is in `web/src/features/reports/recorded.ts`. Every report of the API that can be
compared has the time of the first lead for it, `first_lead_at`, whatever the filters are.

What it cannot see: one old lead that somebody writes down later makes the period before look
recorded, and a source can be new in a business that is not. So a number of leads or a revenue of
more than ten times the one before has no percentage either, only "sebelumnya 5".

[Small changes](#small-changes) have no color either. The leads of the period before have had more
time to be won, so without the third row a recent period would nearly always look worse. The last day
is today for a quarter that is running, and the day that was picked for narrowed dates: on 26
December October can be compared, and Q4 cannot. A quarter that ended on 31 December can from 31
January on, Q1 from 1 May, Q2 from 31 July and Q3 from 31 October.

| Today | Usual quarter, and what it is compared with | Number of leads | Its win rate, revenue | Newest quarter with these compared |
| --- | --- | --- | --- | --- |
| 1 Jan 2027 | Q4 2026, 1 Oct to 31 Dec (92 days), with 1 Jul to 30 Sep | yes | no | Q3 2026 |
| 14 Jan 2027 | the same | yes | no | Q3 2026 |
| 15 Jan 2027 | Q1 2027, 1 to 15 Jan (15), with 17 to 31 Dec | without a color | no | Q3 2026 |
| 30 Jan 2027 | Q1 2027, 1 to 30 Jan (30), with 2 to 31 Dec | without a color | no | Q3 2026 |
| 31 Jan 2027 | Q1 2027, 1 to 31 Jan (31), with 1 to 31 Dec | without a color | no | Q4 2026 |
| 31 Mar 2027 | Q1 2027, 1 Jan to 31 Mar (90), with 3 Oct to 31 Dec | without a color | no | Q4 2026 |
| 29 Feb 2028 | Q1 2028, 1 Jan to 29 Feb (60), with 2 Nov to 31 Dec | without a color | no | Q4 2027 |

So the usual quarter never compares its win rate or revenue: it ends today, or ended at most 14
days ago. Who wants to know picks the quarter in the last column, or narrows the dates.

**"Belum bisa dibandingkan" is on a page at most once,** as the sentence below the period on
Ringkasan and Asal prospek. It is there if both periods have leads and the win rate and revenue of
all leads of the report cannot be compared. The figures, the chart and the tables then only leave
out the number before. A single row of which most leads are open says "sebagian besar masih jalan"
instead. "Cara menghitung" gives the first day of the comparison, for a quarter counted from its
last day, and does not repeat the words. If the period before has no leads, there is nothing to
wait for and no sentence. The other pages have no comparison that depends on the age of the leads,
except [the page of weeks](#on-the-pages), which has a rule of its own.

## Whom to contact

Not a report: it is about today, in the timezone of the organization, and not about a period. Every
open lead is in at most one group, the first that fits:

| Group | Which leads | First |
| --- | --- | --- |
| Janji follow-up | the follow-up day is today or was before | the most overdue |
| Belum dihubungi | still new, came in during the last 30 days, no follow-up day ahead | the longest wait |
| Didiamkan | contacted, no follow-up day, last move or note 7 to 30 days ago | the longest silence |

- The days are calendar days. A lead whose last note is from Monday is "didiamkan 7 hari" on the next
  Monday, whatever the hour. The 7 and the 30 are choices: a week is what a shop can remember, and
  what waited longer than a month would fill the view every day without anybody calling.
- What is older than 30 days is not hidden. The view says how many there are in each of the last two
  groups and links to the list with them (`over_30`).
- A follow-up day ahead means that somebody has a plan, so the lead waits in no group until then.
- Moving a lead clears a day that is not after the day of the move, because the promise was kept, and
  any day when the lead is won or lost. Undoing the move brings it back.
- The line on Ringkasan is the sum of the three groups, without the filters of that page.

## On the pages

Which page has which block is in [usecase.md](usecase.md). Notes about counting are behind "Cara
menghitung" at the end of each report.

**All reports**

- The period, source and partner are in the address, with the names the API uses, and come along to
  other reports, also by way of a page that has none, such as the import. To the list of leads the
  menu takes only the source and the partner. The reports find their period again afterwards.
- A number that links to the list writes the period into the address, so the list has exactly
  those leads.
- Counts and revenue change by percent, rates by percentage points, and the time to contact by
  minutes, hours or days.
- Rupiah on Ringkasan are short, with at most two decimals: "Rp 1,35 jt", "Rp 9,24 M". Asal prospek
  and the tables have them in full.
- "Nilai menang" is not the revenue of the quarter but that of the leads that came in then.
- What was won in the period is a line below it: "Yang menang di periode ini, kapan pun masuknya: Rp
  184,5 jt dari 11 prospek. Sebelumnya Rp 150 jt dari 9." The number before is there also while
  the rates cannot be compared yet, because it does not get better with the age of the leads. It has
  no percentage: the two are only next to each other. How many have no value yet is said
  for both. It is left out if the period before was not
  recorded from its start, or nothing was won then.

**Ringkasan**

- The four bars are for the leads that got to a stage and no further. Each has two parts: still open
  (`open_here`) and lost (`lost_here`), with the totals of both in the key. There is no bar for won
  leads, because nobody is held up there. "Belum dihubungi" includes leads that were lost without a
  contact. The period before is only in the table, and only if the win rate can be compared: how far
  leads got depends on their age too.
- The number of open leads in a bar opens the list of exactly those leads: the filter of the
  list is the stage a lead is in now, while a report counts who ever got to a stage.
- "Kebocoran terbesar" counts only the lost: the step that loses the largest share of the leads that
  got there. By number the first steps would win nearly every time. If two steps lose the same
  share, it is the earlier one. Only steps that at least 50 leads got to count. If there is none, it
  only says before which stage the most leads were lost. Without a lost lead there is no sentence.
- The chart has the number of leads, the win rate or the revenue, by the day the leads came in. It
  has a point per day up to 92 days, so also for the longest quarter, and per month for older
  addresses with more. Their first and last month are cut to the period. The line stops before a day
  or a month that is still going on, because it would seem to drop there. Its number so far is
  below the chart, and in the table. In a young period the win
  rate and the revenue nearly always fall at the right end, because the newest leads had no time to
  be won.

**Asal prospek**

- The table of sources ignores the source filter and the table of partners the partner filter,
  because a single row compares with nothing. They do follow each other's filter.
- A source or partner with fewer than 50 leads has only its counts, "2 dari 7", without a percentage
  or a bar. One lead that was won would be 100% and first. Sorted by Menang these rows are last in
  both directions, the one with the most leads first. Sorted by another column they are in their
  place. Their revenue is there, but not compared: one lead that was won before and none now would
  be 100% less.
- A row of which more than half of the leads are still open says so next to its win rate.
- Won leads without a value are not in the revenue, so a row that has some says how many next to
  it, with fewer than 50 leads too.
- Only partners have the time to contact, because people answer and not a source.
- The order of each table is in the address: `sort_source=-win_rate` is the highest win rate first.
  Rows without a value are last in both directions. A column that is gone gives the usual order, the
  most leads first.

**Respons**

- Leads are grouped by how long they waited, with the win rate of each group beside it. A group can
  be small: one won lead out of two is 50%, so the number of leads is always there. A group that is
  mostly open says so. The period before is not there.
- Leads nobody contacted are in no group. How many there are is below the typical time, in the words
  of the first bar on Ringkasan and with the same numbers: those still waiting (`not_contacted`
  minus `lost_without_contact`), which open the list, and those that were lost before anybody
  talked to them.
- A day or hour is only called the busiest from 30 leads on, and when more than three share the
  first place they are not listed. The busiest hour goes by the count.
- The busiest day has the highest average, not the highest count, because Q4 2026 has 14 Thursdays
  and 13 of every other day. Today counts only for the hours that have begun: the average of a
  weekday is the sum of the averages of its hours, and the hour that is going on counts as a whole
  one. While an hour of a weekday has not been in the period at all, that weekday has no average.
- The grid has a cell per weekday and part of the day with the number in it: morning is 0:00 to
  10:59, midday 11:00 to 14:59, afternoon 15:00 to 17:59 and evening 18:00 to 23:59. No part runs
  past midnight, so the four add up to the day. They are not equally long, so no part is called the
  busiest. Weekdays that are not in the period have a dash. The single hours are in the table.

**Menang per minggu masuk**

- The first and last week are cut to the quarter. A share stays empty while the week is too young,
  with the day it will be there. A dash means that no leads came in that week.
- From day 15 of a quarter on, its first week is old enough for 7 days. The 30 days come between
  day 32 and 38, so before that the quarter before says more. The page still opens with the same
  quarter as the others, because a usual period of its own would show other leads after a click.
- The three figures at the top are about the same leads: those of all weeks that are old enough for
  30 days. If there are none, the weeks old enough for 14 days are used, or else for 7, and the
  longer spans have a dash. Each from weeks of its own could say that more leads were won within 7
  days than within 30.
- All of these leads had the same number of days, so unlike the win rate the figures can be compared
  right away, and their changes do have a color. They are only compared if the period before has
  weeks that are old enough for all three. If not, there is no change and no word about it.

## Small changes

A change is green or red, and called better or worse for screen readers, if it is at least
5% of the number before. Below that it is shown in the color of the text. The rule is
`difference` in `web/src/features/reports/metrics.ts`, and the same for every number on every
page:

| Number | Before | Now | Shown | Part of the number before | Color |
| --- | --- | --- | --- | --- | --- |
| Leads | 1,177 | 1,174 | −0.3% | 0.3% | none |
| Win rate | 12.4% | 12.8% | +0.4 points | 3.2% | none |
| Win rate | 6.0% | 5.0% | −1.0 points | 16.7% | red |
| Median time to contact | 118 minutes | 114 minutes | −4 minutes | 3.4% | none |
| Median time to contact | 38 minutes | 47 minutes | +9 minutes | 23.7% | red |

- Percentages and times are measured against the number before too, not in points or
  minutes. One point is a lot for a win rate of 5% and little for one of 90%.
- The percentage is rounded to one decimal first, so everything written as 5.0% is
  treated the same. Exactly 5.0% has a color.
- After a zero every change is large.

Why 5%: with 1,000 leads in each of two periods in which nothing is different, chance alone
moves their number by about 4.5% (one standard error, `sqrt(2/1000)`). A color below that
would mostly report chance.

This is a weaker rule than the one for differences that stand out, which also asks for 50
leads and three standard errors. A color only says which way a number went that is on the
page anyway, while those sentences claim that something is worth a look. So a color is no
proof: with 40 leads, two fewer are 5% and red.

A percentage near 100% rarely changes by 5% of itself. When the leads that were contacted go
from 91% to 87%, that has no color, although the leads nobody contacted went from 9% to 13%.

## Differences that stand out

Up to three differences in the win rate are named: on Ringkasan as headlines without numbers, on
Asal prospek (source, partner) and Respons (waiting time) with both percentages. The rules are in
`web/src/features/insights/rules.ts` and tested next to it. They work on the breakdown and
the response time report, so the API has nothing extra for them.

Three questions are asked, each of the leads of the chosen period:

1. Is there a source whose leads are won more or less often than those of all other
   sources together?
2. The same for partners. Leads without a partner count as others, but are not named.
3. Are leads with a first contact within an hour won more or less often than those
   contacted later? Leads nobody contacted are in neither group.

A group is compared with the others and not with the average, because a large group is
most of the average itself. A difference is only named if all of this is true:

| Rule | Why |
| --- | --- |
| At least 50 leads in both groups | Two of five is 40%, and says nothing |
| At most half of the leads in both groups are still open | They count as not won. An ad that started last week has a win rate of 0% whatever it is worth |
| At least 5 wins and 5 leads that were not won would be expected in both groups if they were alike | Below that the next rule does not hold |
| The gap is at least three standard errors | Two groups that are alike get this far apart in about 3 of 1,000 cases |
| The gap is at least a fifth of the other group's rate | With 100,000 leads 40% and 41% are surely different, but nobody would act on it |

The standard error is that of two shares with a common rate:
`sqrt(p * (1 - p) * (1/n1 + 1/n2))`, where `p` is the win rate of both groups together. An
example: 10 of 100 against 30 of 100 gives p = 20% and a standard error of 5.7 points.
The gap of 20 points is 3.5 of them, so it is named. 20 of 100 against 36 of 100 is 2.5,
so it is not.

Each question gives at most one answer, the one with the widest gap in points. A source far
below the others pushes them all above it, and naming those as well would say the same
thing again. The widest gap comes first. When the page is filtered by a source, the
first question is left out, and the second with a partner. On Asal prospek both stay, because
each table leaves out its own filter. If nothing stands out, Ringkasan has no such block.

What the rules cannot do:

- They do not say why. The sentences give two percentages and never a cause. Leads from ads
  may be won less often because of the ads, or because people click on them who only wanted
  a price. On Respons the sentence of the page says so, on Asal prospek "Cara menghitung".
- Open leads count as not won. A group that is mostly open is not named, but one that came in
  somewhat later than the other still looks a little worse than it will in the end.
- With 20 sources there are more chances for a coincidence than with three.
- There is no rule for the time to contact of a partner. The table of partners has the median
  and how many of the leads it is made of.

### The quarter "Coba demo" opens

The newest quarter that ended more than 30 days ago, with both dates in the address: Q3 2026 until
30 January 2027, Q4 2026 from the 31st. It is the newest one whose rates can be compared.

I made the demo data for each day of a year (26 December 2026 to 26 December 2027) and applied the
rules above. In this quarter the ads and the waiting time stood out every time, and also with data
that was 30 days old. The usual quarter is no choice for the demo: with fresh data nothing stood
out on 104 of the 366 days, all of them between day 15 of a quarter and the 11th of its second
month. On 82 of these days more than half of the leads were still open.
`TestDemoQuarterHasSomethingThatStandsOut` checks 15 days, among them every change of quarter in
2027, with data that is new and 30 days old.

Data that is at most 30 days old covers this quarter to its last day. Older data may not, and then
the number of leads seems to drop. So the demo has to be renewed at least every 30 days.

## A known gap

Where the clocks go back at midnight, 0:00 happens twice that day, and the
reports start the day at the second one. A period that begins or ends on such a
day misses an hour of leads or has one too many. In the time series and the cohorts
the first of the two hours counts for the day before. The filter on the list of
leads starts the day at the second one too.

I went through every timezone in the Postgres image (tzdata 2026f) from 2020 to
2037. From 2024 on this happens only in the Azores and in Havana, on at most one
day a year. In the years before there are a few more, such as Amman and Gaza until
2021 and Scoresbysund until 2023. Governments change these rules, sometimes at
short notice: in that data Cuba does not turn its clocks back in 2026. Indonesia
does not change its clocks, so it never happens there.

## Two decisions behind the queries

**A skipped stage counts as passed.** A lead that goes from contacted straight to
won is counted under qualified and proposal too. Otherwise the funnel could get
wider further down, and a team that does not record every step would seem to lose
people at stages it never uses. The price is that the funnel cannot show how
often a stage is skipped. For a lost lead the stage it was lost from counts, and
that is only in its last event.

**Time to contact and cohorts read the columns on `leads`, not `lead_events`.**
The events are the source of truth, but `first_contacted_at` and `closed_at`
repeat what they say and are written in the same transaction. Reading them saves
joining several rows per lead. It is only right as long as the two cannot
disagree, and `TestPostgresLeadColumnsFollowEvents` checks that: it works the
columns out again from the events, for leads added by hand, by API and by import.
Without that test I would read the events.
