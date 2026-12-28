# Changelog

There are no releases yet. `main` is what runs, and this is what was merged into it, newest
first.

## Unreleased: ready for release

- A new business can add its first sources and turn on keeping phone numbers right in the form for its
  first lead.
- "Perlu dihubungi" shows the last note of a lead, and "Hubungi lagi nanti" puts it off to another
  day without opening it.
- The history of a lead has the newest on top.
- The overview says what was won in the period, whenever those leads came in.
- The list says which lead was deleted, and a new lead that "Perlu dihubungi" leaves out says why.
- Changed: the line of a chart stops before a day that is not over yet. It used to drop to 0 every
  morning.
- Changed: fields that are switched off look switched off, in the demo too.
- Fixed: a row that was moved in "Perlu dihubungi" still showed the stage from before.
- Fixed: in a new database the page of a large import took half a minute, and deleting its leads
  failed. The import now tells Postgres about its rows at once.
- Fixed: undoing a move does not bring back a follow-up date that was removed since.
- The warning before the leads of an import are deleted counts those with corrected data too.
- A page whose server is slow, asleep or out of reach says so and can be asked again. Without a
  connection it used to say "Memuat" for good.
- Whoever renames a source or partner is told that forms sending the old name will be refused.
- Moving a new lead straight to a later stage says that this also counts as the first contact.
- The log says in which stage a deleted lead was, and "2 prospek lain memakai nomor yang sama" links to
  them.
- A new business sees what to do first on the overview, instead of figures of 0.
- After an import the button to its leads comes first, and the one that deletes them last.
- Fixed: a double tap on "Tampilkan berikutnya" moved a lead that had just appeared under the finger.
- Fixed: between 768 and 1280px the WhatsApp button in the list was cut off.
- Amounts on the overview have up to two decimals. With one, Rp 1.345.000 and Rp 1.255.000 were both
  "Rp 1,3 jt".
- Fixed: when the answer to a new lead, a note or a move got lost, the page asked to try again, which
  added it twice or said that somebody else had moved the lead.
- Lists make each date format once, and the members page and the overview no longer move while they load.
  All pages are measured with Lighthouse now, see [docs/performance.md](docs/performance.md).
- The demo data is renewed every week by a workflow, see [docs/deploy.md](docs/deploy.md).

## Unreleased: following up

- "Perlu dihubungi" is a second view of the list of leads: promised follow-ups, new leads that wait and
  those nobody wrote to for 7 to 30 days. The overview has one line with the number.
- A lead has notes, one follow-up date with quick choices, and a button for its next stage with a way
  back. The form for any stage and time is one click further.
- Losing a lead asks for the reason. The overview counts them, and each number opens its leads.
- All leads of an import can be deleted at once. Then the same file can be imported again.
- The CSV download has the follow-up date and the lost reason, and an import reads the reason.
- The demo account sees the new buttons switched off, with one sentence why.
- Changed: the demo data looks like a business that is looked after. No lead waits for months.
- Changed: the button that imports a file comes before the list of its problems.
- The list by who waits the longest is about four times as fast with 300,000 leads.
- Fixed: renewing the demo could deadlock with someone who signed in at that moment.
- Needs migration 10, before the merge.

## Unreleased: fewer pages, and quarters

- The menu has five items: Ringkasan, Prospek, Asal prospek, Respons and Pengaturan. The funnel is
  on the overview, the speed and the hours are on Respons, an import starts from the list of leads,
  and sources and partners are a section of the settings. Old addresses lead to the new ones.
- Changed: a period is a quarter, or some days of one, instead of the last 7, 30 or 90 days or 12
  months. In the first 14 days of a quarter the pages open with the one before.
- The list of leads opens with all of them, and a quarter is a filter. A number in a report that
  links to its leads takes the period along.
- A page has at most one sentence that explains something. The rest is behind "Cara menghitung" at
  its end. The p90, the shares per waiting time and the numbers of the period before next to the
  hours are gone.
- Every row of the sources and partners has a button that filters all reports by it. What is picked
  is shown on every page and can be taken off there.
- What stands out on the overview links to the sentence with the numbers.
- The page of an import links to the leads it added. Before an import the page says if phone numbers
  will not be kept. Its link to the setting opens a new tab, so the chosen file stays.
- Fixed: a file can be imported again once every lead it added was deleted. Until then the message
  says how many are left and links to them.
- The check of a file names the sources and partners that do not exist yet, and links to where they
  are added.
- Tables turn into cards below 768px, not 640px, so nothing has to be scrolled sideways there. What
  stands out on the overview is a row of its own, and the page of a lead fills both columns.
- A WhatsApp button opens a chat with a lead, for owners and admins, if the number was stored. It
  sends nothing by itself. Without it the page of the lead says why. In the demo it is switched off.
- The list says since when a lead is in its stage, and can be sorted by who waits the longest. For
  new leads that is the usual order. On phones a lead takes two lines.
- A period is no longer compared with one before that the business was not there for in full, and
  what grew more than tenfold has the number before instead of a percentage.
- Respons tells leads that still wait for an answer from those that were lost without one.
- The revenue of a source or partner says how many of its won leads have no value yet.
- Changed: the revenue of a source or partner with fewer than 50 leads is not compared, like its win
  rate.
- Changed: an import takes files up to 4 MB, no longer 10, on every server. Vercel does not let more
  through.
- The limit of a CSV download is named when a file is too large, no longer before the click.
- The revenue on the overview says that it is about leads that came in during the period, and the
  chart of won leads that its days are those they came in on.
- Fixed: a page that was open while an owner or admin became a viewer kept whole phone numbers until
  it was loaded again.

## Unreleased: a new look, and labels that say what is counted

- The pages have a new look: white cards on a pale green, Plus Jakarta Sans, and one color for
  each source on every page. The menu has three groups, and on a phone the filters are behind
  one button.
- The funnel has four bars for the leads that are held up, each split into open and lost. The
  open ones link to the list with exactly those leads. The largest leak counts only the lost.
- Changed: one win rate as the main number, of all leads. The one of closed leads is a small line.
- Changed: percentages and revenue of a period that ended less than 30 days ago are not compared
  with the period before. The number of leads has no color while today is in the period, and a
  shorter wait is not called better when fewer leads were contacted.
- The same holds for an older period of which more than half of the leads are still open, and
  sources with fewer than 50 leads have no percentage on the overview.
- Every median says how many leads it is made of and how many were not contacted. The breakdown
  has `contacted` for that, and the groups of waiting times have `lost`.
- Differences that stand out leave out groups of which most leads are still open.
- The page with the cohorts is called "Menang per minggu masuk" and opens with 90 days. Its three
  figures are about the same weeks.
- Arrival times are shown per part of the day, and per hour in the table.
- The period comes along through the whole menu. The filter of the list of leads is called
  "Tahap sekarang".
- Changed: the API of the demo runs at Vercel. `render.yaml` is gone, the settings are in
  [docs/deploy.md](docs/deploy.md).

## Unreleased: leads that can be corrected

- Adding and moving a lead takes the time when it happened, on the clock of the organization.
- A lead can be edited, also after it was won, and its last move can be undone. Both are in the
  activity log.
- Changed: a lead that is lost straight from new needs an answer to whether it was contacted
  (`was_contacted`).
- Changed: winning a lead needs its final value, or `null` if it is not known. It no longer
  keeps the estimate without a word.
- The preview of an import counts rows without a code and dates without a time, and names the
  columns it does not read.
- Changed: an exported file has the time of each stage instead of `first_contacted_at` and
  `closed_at`, and can be imported again with the same stages and times.

## Unreleased: a free public demo

- Registration can be closed with `REGISTRATION=closed`. The API then starts without a mail
  server, and inviting someone says that there is none.
- "Coba demo" on the sign-in page, if a demo account is set when the pages are built. It is
  the main button there and opens the overview of the last 90 days. Every page then says that
  the data is made up.
- On phones the filters of the lead list are behind one button that counts them.
- The limit of a CSV download is named before the click, with `VITE_EXPORT_MAX_ROWS`.
- Changes below 5% are no longer green or red.
- The pages can be served by Cloudflare, with a Worker for `/api`. With `PROXY_SECRET` the API
  only answers to that Worker.
- The sign-in page shows up while the API is still starting, and goes on by itself.
- `cmd/seed` has separate passwords for owners and read-only accounts, and `-replace` renews
  the demo data.
- The API does not start on a database that lacks a migration.
- Changed: `RATE_LIMIT_USER` and `RATE_LIMIT_EXPORT` count per user and address, no longer per
  user alone.
- Changed: `SEED_PASSWORD` alone is not enough anymore, `SEED_VIEWER_PASSWORD` belongs to it.

## 2026-12-25

- Leads as a CSV file, with the filters of the list.
- Invites by email, roles, switching between organizations, and a log of who changed what.
- API keys and settings of the organization in the web app.
- Limits for requests, a Content Security Policy and other browser headers, a threat model.
- The overview names differences that are larger than chance.

## 2026-12-24

- Reports in the web app: overview, funnel, waiting time, sources and partners, hours, weekly
  cohorts.
- The queries behind them, demo data with planted findings, and the first measurements with a
  million leads.
- Leads with stages, sources and partners, CSV import, and an endpoint for other systems.

## 2026-12-23

- Registration, sign-in and sessions that can be revoked at once.
- The design system, and the foundations: API, web app, database, tests and CI.
