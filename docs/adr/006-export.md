# 006. Leads as a CSV file

Status: accepted, December 2026

## Context

People want their leads in a spreadsheet: for a bookkeeper, for a mail merge, or
because they do not want to depend on Corong. That file leaves the reach of every
check in the API. It also holds text that strangers typed into a form.

## Decisions

**The export is the list without pages.** `GET /leads/export.csv` takes the filters
of `GET /leads` and runs the same query with the same checks, so the two cannot
disagree about what a filter means or who may see what. Every role can export,
because every role can read the list. Viewers get masked phone numbers in both.

**Too many leads is an error, not a shorter file.** Above `EXPORT_MAX_ROWS` (20,000)
the answer is a 422. A file that silently stops somewhere would end up in a report as
if it were complete. The person can choose a shorter period and export twice.

**No file without an entry in the audit log.** Both happen in one transaction, and the
file is only sent after it. The entry has the filters and the number of rows, without the
IDs of a source or partner that matched nothing, which may be someone else's. Of a
search it only says that there was one, because the text can be a name or a phone
number.

**Cells that a spreadsheet would run get an apostrophe in front.** That is any cell that
starts with `=`, `+`, `-`, `@`, their wide forms, a tab or a line break, also after
spaces, quotes and invisible characters. Excel with Indonesian settings splits a line at
semicolons, also inside quotes that started in the middle of its cell, so the same goes
for what comes after a semicolon. The apostrophe is visible in some programs and stays
in the text if the file is imported again. I prefer that to a formula.

**An import can read the file.** Columns that both know have the same name, and times
are written the way an import reads them, in the timezone of the organization. Phone
numbers from other countries start with 00, or an import would take a Japanese one for
an Indonesian one. Each stage has a column with the time it was reached, so a lead comes
back with the same stages at the same second. At first the file only had the last stage,
and an import made new leads of them without a word. The stage is still there for people
who read the file. An import works it out from the times, and its preview names every
column it does not read. `lost_reason` is read, with the text after "Lainnya:". `follow_up_on` is not, and
notes are not in the file: they are written for the people of the business, and a file goes to others. A number that is not stored is not in the file either, so such
leads are no longer recognized as the same contact. The file starts with a byte order mark,
or Excel shows names with accents wrong.

## Limits

- The whole file is in memory until the client has read it. One of 20,000 leads is a few
  MB, with the longest names possible it can be more than ten times that. So a user
  can make 5 a minute (`RATE_LIMIT_EXPORT`), and only 4 files are there at the same time,
  at most 2 of one organization. One more gets a 503.
- The columns are separated by commas. Excel with Indonesian settings expects
  semicolons and puts everything in one column when the file is opened with a double
  click. Importing it through Data, From Text/CSV works.
- What happens to a file after the download is out of reach. The audit log says who
  has one.
