# What the app is used for

Every page and every block has to help answer one of the questions below, or it is removed. Phase 7a
rearranged the web app on this basis, and phase 7b adds what is needed to follow up leads. How
numbers are counted is in [analytics.md](analytics.md), who may do what in [authz.md](authz.md).

## 1. Who uses it

- **The owner** of a small business whose leads come from WhatsApp, forms, ads and referrals.
- **The admin**, who answers leads and keeps the list up to date. Often the owner too.
- **Someone who only looks** (role "Hanya lihat"), such as a bookkeeper. The demo account is one.

They are busy, open the app on a phone as often as on a laptop, and are not analysts. **All of this
is an assumption.** Nobody outside uses the app yet, the demo data is made up, and I have not asked
any business. The first real users should correct this page.

## 2. The questions

| # | Question | How often (a guess) | What they do with the answer | Page |
| --- | --- | --- | --- | --- |
| 1 | Siapa yang harus dihubungi hari ini? | Several times a day | Open the chat, then move the stage or pick the next date | Prospek, Perlu dihubungi |
| 2 | Orang ini sudah sampai mana, dan terakhir bicara apa? | When a customer calls or writes | Search the name, read the history, reply, write down what was said | Prospek, detail |
| 3 | Yang baru masuk dicatat di mana? | Daily, or in batches | Add one, import a file, or take a wrong import back | Prospek |
| 4 | Berapa yang masuk, berapa yang jadi, nilainya berapa? | Weekly | Know whether it goes well | Ringkasan |
| 5 | Prospek tertahan di mana, dan kenapa tidak jadi? | Weekly | Follow up the held-up leads, change the price or the offer | Ringkasan |
| 6 | Sumber dan mitra mana yang menghasilkan? | Monthly, or before paying for ads | Spend more or less, give leads to another partner | Asal prospek |
| 7 | Kami cukup cepat membalas? Kapan harus ada yang jaga? | Monthly | Plan who is on duty and when | Respons |
| 8 | Prospek yang baru lebih cepat jadi daripada yang dulu? | Once a quarter | See whether a change helped | Menang per minggu masuk |
| 9 | Siapa yang boleh masuk, dari mana prospek dikirim? | Rarely | Invite, connect a form, add a source | Pengaturan |

Question 1 was "Siapa yang belum dibalas?". Whoever was promised a call, or was forgotten halfway,
has to be contacted just as much as somebody new.

## 3. What was changed, and why

### The old pages, phase 7a

"Cara menghitung" is one button at the end of each report. It opens the notes that leave the page.

| Old page | Block | Decision | Where and why |
| --- | --- | --- | --- |
| Menu | Headings Laporan, Prospek, Atur | Remove | Five items need no groups |
| | Impor; Sumber dan mitra | Move | A button on Prospek; a section of Pengaturan. Neither answers a question of its own |
| | Business name, Ganti usaha, name and role, Keluar | Keep | |
| All reports | Line under the title | Remove | The title and the headings say it |
| | 7, 30, 90 hari, 12 bulan, Pilih tanggal | Replace | Quarter and year, see section 4 |
| | "…, dibandingkan dengan …" | Trim | The dates of the period stay. The dates before go to Cara menghitung |
| | "Lihat daftar prospeknya" | Remove | The numbers of open leads link to the list with the period, Prospek in the menu opens all of them |
| | Selects for source and partner | Keep | Behind "Filter lain". Not on Asal prospek, where the rows do this |
| | Notice about unusable dates | Keep | Only when true. It names the quarter that is shown instead |
| | Notes about counting, hints to scroll | Remove | Notes to Cara menghitung. A page keeps one sentence, see section 4 |
| Ringkasan | Nilai menang, with how many have no value yet | Keep | Lives here, with "dari prospek yang masuk di periode ini": without it the figure reads as all sales of the quarter |
| | Menang dari semua prospek | Keep | Lives here as "Menang": "8,0%", "41 dari 512", "Dari yang sudah selesai: 42,3%" |
| | Prospek masuk | Keep | Lives here. Removed from the speed, arrival and weeks pages |
| | Median kontak pertama | Move | Respons, question 7 |
| | Sumber mana yang jadi penjualan | Merge | Into the table of Asal prospek. The same question twice |
| | Selisih yang menonjol: headlines | Keep | Here as "Yang menonjol", without percentages, each a link |
| | Same: sentences with percentages | Move | Asal prospek (source, partner) and Respons (waiting time). Counts, empty state and "Buka …" links go |
| | Trend, chart and table | Trim | Only Prospek masuk, Menang, Nilai menang. Bars and Respons answer the other three. No notes |
| Corong | Four bars with shares, table | Merge | Ringkasan replaces its smaller copy, so "Buka corong lengkap" goes |
| | "Dari … yang masuk, … Sisanya …" | Merge | Its totals go into the key: "Masih jalan 213", "Tidak jadi 96" |
| | What each stage means, under each bar | Move | Cara menghitung. The form that moves a lead keeps it |
| | Kebocoran terbesar | Trim | One sentence `funnel.leak.*`, or `funnel.most.*` if no step has 50 leads |
| | Period before, in the bars | Remove | Only in the table, if it can be compared |
| Kecepatan respons | Belum dihubungi, figure and last bar | Remove | It is the first bar on Ringkasan |
| | Median kontak pertama | Keep | Respons, as "Biasanya dihubungi dalam". Nobody has to know what a median is |
| | 90% kontak pertama dalam | Remove | For analysts. The bars show how many waited long |
| | Bars per waiting time, table | Move | Respons, without the period before and the share of all leads |
| Waktu masuk | Hari and Jam paling ramai | Move | Respons, without "sebelumnya …" |
| | Paling banyak masuk (part of the day) | Remove | The grid shows it, and the parts are not equally long |
| | Grid per part of the day, table per hour | Move | Respons, without the key of the shades and "Periode sebelumnya" |
| Perbandingan | Tables of sources and partners | Move | Asal prospek. Only partners keep the median: people answer, not a source |
| | "Dari yang selesai" per row | Remove | Two win rates per row is one too many |
| | "sebagian besar masih jalan" per row | Keep | Says why a rate is low |
| | "Klik satu baris …" and the click | Replace | A button in every row |
| Menang per minggu masuk | Menang dalam 7, 14, 30 hari; grid, table | Keep | Not in the menu, linked from Ringkasan. "Pilih 90 hari" goes with that choice |
| Prospek | Tambah prospek | Keep | Impor beside it |
| | Seven columns | Replace | Nama, Tahap, Di tahap ini, Sumber, Mitra, Nilai, WhatsApp. Exact times are in the detail |
| | Cards on phones | Replace | Name, stage, waiting, WhatsApp button. Nothing else |
| | Six filters | Trim | Period, Tahap and Cari in sight, Sumber and Mitra behind "Filter lain" |
| | Chips, "Hapus semua filter" | Keep | No chip for the period, the control shows it |
| | Unduh CSV | Move | Below the list, without its two sentences. A file that is too large still says so |
| Detail, Tambah, Impor | All blocks | Keep | WhatsApp button at the name in the detail. Impor gets a new address and a link back |
| Pengaturan | Usaha, Anggota, API key, Aktivitas | Keep | Sumber dan mitra joins them. The curl example is folded |

Sign-in, registration, invites and unknown addresses stay as they are.

- **The same number on two pages** is allowed once: "Belum dihubungi: 26 masih jalan, 12 tidak jadi"
  stays below the typical time on Respons, as in the first bar on Ringkasan. Without it a fast time can hide leads nobody answered.
- **One word for lost leads:** "Tidak jadi", as the stage is called. "Gugur" goes.

### Following up, phase 7b

No new menu item. Section 4 has the details.

| Feature | Question | Where |
| --- | --- | --- |
| "Perlu dihubungi" | 1 | A second view of Prospek, and one line with its count on Ringkasan |
| Button to the next stage | 1 | In the rows of Perlu dihubungi and in the detail. Not in "Semua prospek", which is for looking up |
| Follow-up date | 1 | Picked in the detail, read in Perlu dihubungi |
| Notes | 2 | In the detail, in Riwayat. Nowhere else |
| Reason for losing | 5 | Asked by the form that moves a lead, shown under Keterangan. The summary is on Ringkasan only |
| Order by waiting for all stages | 5 | "Urutkan" on Prospek, as before. It only gets faster |
| Delete all leads of one import | 3 | The page of that import |
| Import page on phones | 3 | The import button comes before the list of problems |
| Follow-up date and reason in the CSV | 2, 5 | Two more columns of "Unduh CSV" |
| Demo account sees buttons switched off | 1, 2 | Wherever these buttons are, see section 5 |

**Changed from the plan**

- **A move takes away a follow-up date that has come.** In the plan the date stayed until somebody
  removed it. Then a lead that was called and moved would still be at the top of Perlu dihubungi as
  late. A later date stays, because that promise is still open. Undoing the move brings the date back.
- **Before all leads of an import are deleted**, those with a follow-up date count as worked on too,
  not only those that were moved or have a note. A date is work that would be lost as well.

### Before the release

No new page and no new menu item. What was missing was found by asking where somebody gets stuck.

| Feature | Question | Where |
| --- | --- | --- |
| The first sources, and keeping phone numbers | 3 | Tambah prospek |
| "Hubungi lagi nanti" | 1 | In the rows of Perlu dihubungi, for leads somebody has talked to |
| The last note | 1, 2 | Below the name in Perlu dihubungi |
| The newest on top | 2 | Riwayat in the detail |
| What was won in the period, whenever it came in | 4 | A line in Nilai menang on Ringkasan |

- **Keeping numbers stays off for a new business.** They are other people's numbers, so it takes a
  click. But the click is now where the first number is typed, because a number that was not kept
  does not come back.
- **A row of Perlu dihubungi has a third choice after all.** Phase 7b kept "Tidak jadi" out of the rows,
  because a wrong press ends a lead. Another day ends nothing and can be picked again.
- **What was won in the period is a line, not a card.** All other figures of the page are about the
  leads that came in, so a second large figure next to them would look like a contradiction.

## 4. The pages

The menu is **Ringkasan, Prospek, Asal prospek, Respons, Pengaturan**, on phones behind "Buka menu".
Ringkasan is marked as current on the page of weeks too, Prospek on add, import and detail.

**The sentence.** A page has room for one, below the period. If win rate and revenue cannot be
compared yet, Ringkasan and Asal prospek have "Persentase dan nilai menang belum bisa dibandingkan
dengan periode sebelumnya, masih terlalu dini.", and the single figures do not repeat it. Without the
period in it, it read as if what stands out below it did not count either. A business that has just
begun has "Belum dibandingkan dengan periode sebelumnya, karena prospek pertama baru masuk 14 Okt
2026." instead. Otherwise it is the one listed below, if any. Hints of fields, questions before a change, errors and empty states do not count.

**The period**, on all reports. The list has the same control:

- A year and buttons Q1 to Q4, on phones behind one button such as "Q4 2026". Quarters that have not
  begun are not there. Years start with the oldest lead (`GET /leads?sort=created_at&limit=1`).
- "Persempit tanggal" opens two dates within the quarter. A click on the quarter brings it all back.
- The address keeps `from` and `to`. For the current quarter `to` is its last day, and reports stop at
  today, so tomorrow the same address has a day more.
- Without dates: the current quarter, or on its days 1 to 14 the one before, in the timezone of the
  business. On those days a report without a lead links to the new one, "Lihat yang masuk di Q1 2027".
- Older addresses with dates across quarters still work: the dates are shown, no quarter is pressed.
- A comparison is still with as many days right before, not with the quarter before by name.
- The list opens with "Semua waktu", for questions 1 and 2: whoever still waits may have come in
  last quarter. A quarter is a filter there. The period of a report does not come along through the
  menu, only with a number that links to its leads. An empty list with dates offers all time.
- If an answer takes more than four seconds, one line at the bottom of the window says that the server is
  slow. The page asks on by itself, for as long as at the beginning of a visit. After that,
  or without a connection, it says so and has the button "Coba lagi".
- A lead that was just added says so if the list it came from does not show it. In Perlu dihubungi
  that is one that came in more than 30 days ago.
- The usual period always ends today or less than 30 days ago, so it never compares win rates or
  revenue. An older quarter does.
- Coba demo opens the newest quarter that ended more than 30 days ago. Most of its leads should have
  an outcome by then, so a difference can stand out. A test has to check that one does.

**Ringkasan**

A business without any lead sees none of this, only how to add the first ones: "Tambah prospek" and
"Impor prospek".

1. Right below the title, above the period: "Perlu dihubungi: 12 prospek", a link to that view.
2. Period, "Filter lain", sentence.
3. Prospek masuk, Menang, Nilai menang. Desktop: one row. Phone: two side by side, the value below.
   Nilai menang ends with what was won in the period, whenever it came in.
4. Prospek tertahan di mana: key with totals, four bars whose open leads link to the list, the largest
   loss, "Lihat sebagai tabel". Below it, also below the table: "Kenapa tidak jadi".
5. Yang menonjol: up to three links such as "Iklan Instagram lebih jarang menang", to the
   sentence with the numbers. Not there if nothing stands out. Desktop: in one row. Phone: below each other.
6. Trend, link "Menang per minggu masuk". Won leads and their value are "per hari masuk".

**The line about Perlu dihubungi** counts the leads of all three groups, without the older ones. It
does not follow the period, source or partner of the page: it is above them, and its link has none of
them. At 0 it is "Tidak ada yang perlu dihubungi hari ini.", without a link. It is not there while it
is loading, if it failed, or if the business has no leads. A failure must not read as 0.

**Kenapa tidak jadi** is a short list with a number per reason, the most frequent first, then
"Lainnya", and "Belum diisi" last. Reasons without a lead are left out. There are no percentages, and
without a lost lead there is no list.

- It counts like the rest of the page: leads that came in during the period, with the source and
  partner that are picked, and are in the stage Tidak jadi now. So its numbers add up to "Tidak jadi
  96" in the key.
- Every number links to exactly these leads: `/prospek?stage=lost&lost_reason=price` with the dates,
  source and partner. The others are `no_reply`, `elsewhere`, `not_served`, `only_asking` and `other`.
  `none` is "Belum diisi": lost without a reason, from before 7b, the API or an import.
- On the list the chip says "Alasan: Harga" or "Alasan: belum diisi". It goes when another stage is
  picked or the one of the stage is removed. The filters have no control for it.

**Menang per minggu masuk:** link back, period, "Filter lain", three figures, grid or table.
Sentence: "Yang masih kosong, minggunya belum cukup lama."

**Prospek**

1. Tambah prospek and Impor, on phones below the title.
2. The switch "Semua prospek" and "Perlu dihubungi". The menu opens the first one, for questions 2
   and 3.
3. Period, Tahap, Cari, "Filter lain", chips.
4. "Urutkan", then the list. Desktop: table. Phone: short cards.
5. How many are shown, "Tampilkan berikutnya", Unduh CSV.

- "Urutkan" has "Terbaru masuk" and "Paling lama menunggu". With the stage Baru the second one is the
  usual order, so whoever waits the longest is first. It is how long a lead has been
  in its stage. Won and lost leads wait for nothing: they come last, and in a list of only those
  there is nothing to pick.
- "Di tahap ini" says since when a lead is in its stage: "menunggu 3 jam" for a new one, "sejak 12
  hari lalu" for the other open stages, "selesai 3 Nov" for won and lost ones, with the year if it
  is another one. Below it is when the lead came in, "masuk 28 Okt", except for new leads and on
  phones. The time is written as everywhere, such as "1 jam 54 menit".
- The first button on the page of an import opens the leads it added, "Lihat prospek dari impor ini". The chip then
  names the file, for viewers only "Dari satu impor", because they may not open imports.
- The WhatsApp button opens `https://wa.me/` and the number in a new tab, without a message. It needs
  a stored number and a role other than viewer: viewers get a masked number, not an empty one. If no
  lead in the list has one, there is no column.
- Without the button the detail says why, at the number: it was never given, it was not kept because
  the setting is off, or it came in before the setting was on. Owners and admins get a link to the
  setting. Viewers only read that the button is for owners and admins.
- The demo account sees the button switched off, with one sentence about why. It never opens a chat:
  the leads are made up, but a made-up number can belong to somebody.
- Unduh CSV has two more columns. `follow_up_on` is a date such as 2026-12-28. `lost_reason` has the
  words of the screen, and with a text "Lainnya: pindah kota". Notes are not in the file.
- Impor says above its button that numbers are not kept while the setting is off, because the same
  file can only be imported again after all of its leads were deleted. The link to the setting
  opens a new tab, so the chosen file stays. Coming back with the setting on takes the remark away.
- A file that was imported before is refused as long as one of its leads is left. The message says
  how many there are and links to them, and to the result of that import with the rows that did not
  come in. An import without a lead left says so in the list, instead of "Kurangi filternya.",
  unless the business has no leads at all.
- The check of a file names the sources and partners that do not exist yet. Its link to add them
  opens a new tab, so the chosen file is still there, and it is checked again when somebody comes
  back. Whoever may import may also add them, and viewers read who can do both. Nothing is ever
  added by itself. After the import the names stay in this tab only, because the server does not
  store them.
- Storing numbers is off for a new business, and only counts for leads added afterwards. The hint of
  that setting has to say that the button needs it.
- Tambah prospek in a business without a source asks "Prospek Anda datang dari mana?" and adds what is
  picked of WhatsApp, Iklan, Rekomendasi and Situs web. The form follows on the same page. A link
  leads to Pengaturan for other names. If there is only one source, it is picked already.
- While numbers are not kept, the field for one has the button "Simpan nomor mulai sekarang" below
  it. It changes the setting for the whole business and leaves the form as it is.
- After the check of a file comes first what has to be known before importing: the four figures, the
  missing names and the remarks. Then the button "Impor 512 prospek", and the list of problems below
  it, on every width. "UTF-8" is never broken or cut off.
- An import may have the column `lost_reason`, with the same words as the export. It is optional. A
  word that is not one of the six, or a reason without `lost_at`, is a problem of that row.
  `follow_up_on` is not read, and the check says so as for any other column.
- The page of an import ends with "Hapus semua prospek dari impor ini". It asks "Hapus 512 prospek
  dari impor ini?" and says:
  - "38 di antaranya sudah dipindahkan tahapnya, diubah datanya, punya catatan, atau punya tanggal
    follow-up." Moves that came with the file do not count. At 0 the sentence is not there.
  - "Riwayat dan catatannya ikut terhapus dan tidak bisa dikembalikan."
  - "Angka di laporan juga berubah, termasuk untuk periode yang sudah lewat."

  The buttons are "Hapus 512 prospek" and "Batal". The numbers are those of the leads that are left,
  not of the rows that once came in. Afterwards: "512 prospek dihapus. Berkas yang sama bisa diimpor
  lagi." Without a lead left the page says "Tidak ada lagi prospek dari impor ini yang tersimpan.",
  and the button and the link to the leads are gone. Aktivitas has "Menghapus 512 prospek dari impor
  prospek.csv", and ", 12 di antaranya sudah menang" if some were, without names of leads.

**Perlu dihubungi** is `/prospek?contact=due`. "Today" is the day on the clock of the business, also
for the count on Ringkasan. Only open leads are in it, each exactly once:

| Group | Below its name | Which leads | Order | Column "Waktunya" |
| --- | --- | --- | --- | --- |
| Janji follow-up | "hari ini atau sudah lewat" | Any open stage, with a follow-up date of today or earlier | Earliest date first | "hari ini", "terlambat 3 hari" |
| Belum dihubungi | "masuk 30 hari terakhir" | Stage Baru, no follow-up date, came in 0 to 30 days ago | Came in first, first | "menunggu 3 jam" |
| Didiamkan | "tidak ada perpindahan atau catatan 7 sampai 30 hari" | Dihubungi, Memenuhi syarat or Penawaran, no follow-up date, last activity 7 to 30 days ago | Longest quiet first | "didiamkan 12 hari" |

- **Days are calendar days** in the timezone of the business: the date of today minus the date of the
  moment. The time of day does not matter, so nobody comes or goes in the middle of a day. On 27
  December 30 days ago is 27 November, whatever the hour. That day still counts as 30, and 26
  November is older.
- **Last activity** is the latest of when the lead came in, its moves and its notes. A move counts at
  the time that was given for it. Picking a date or correcting data is no activity. A note does not
  make a new lead contacted.
- **The date decides first.** A lead with a date of today or earlier is only in Janji follow-up,
  however old it is. A lead with a later date is in no group and in no count below, whether it is new
  or already contacted. It comes back on its day.
- **Older leads** are one line at the end, also if there is nobody to contact: "Tidak ditampilkan
  karena sudah lebih dari 30 hari: 26 belum dihubungi, 41 didiamkan." Each number with its words is a
  link. A part that is 0 is left out, and without both there is no line.

| Link | Exactly these leads | Chip |
| --- | --- | --- |
| `/prospek?contact=new_over_30` | Stage Baru, no follow-up date, came in 31 or more days ago | "Belum dihubungi lebih dari 30 hari" |
| `/prospek?contact=quiet_over_30` | Dihubungi, Memenuhi syarat or Penawaran, no follow-up date, last activity 31 or more days ago | "Didiamkan lebih dari 30 hari" |

These two open in "Semua prospek", with its usual filters, order and Unduh CSV. A list with the stage
Baru and a period is not the same: it also has leads with a later date.

- **Filters.** Only Sumber and Mitra stay, behind "Filter lain", with their chips. Groups, counts and
  the links to older leads follow them. They come along through the switch, in both directions, and
  everything else is left behind. Period and Tahap are not there, because the groups decide that.
  Nor is Cari: somebody who is not found here may well be a lead. "Urutkan" and Unduh CSV are not
  there either. If such a filter is in the address, it is ignored.
- **The number of leads** is next to the name of each group. The three add up to the line on
  Ringkasan if no filter is on. A group without a lead has no heading. "Tampilkan berikutnya" goes on
  through the groups. If there is more than one page, "Semuanya 200 prospek: 86 janji follow-up, 39
  belum dihubungi, dan 75 didiamkan." is above the first group, because the new leads can be far below
  the promises.
- **A row on desktop:** Nama, Tahap, Waktunya, Mitra, Nilai, WhatsApp, button to the next stage. Below
  1280px without Mitra and Nilai, so the buttons have room. "Semua prospek" leaves out Mitra there.
- **A card on phones:** name, stage, Waktunya, and below them WhatsApp and the button to the next
  stage. They are next to each other if both fit, otherwise below each other in full width.
- **The last note** is below the name with its day, "20 Nov: Minta dikirimi contoh warna", for
  everyone who may read notes. The API sends the first 200 characters, and the page cuts them off after two or three
  lines. Without a note there is nothing.
- **"Hubungi lagi nanti"** is for the groups Janji follow-up and Didiamkan. A new lead was not
  contacted once, so there is no "lagi". It changes the buttons of the row to "Besok", "3 hari lagi",
  "Seminggu lagi" and "Batal". Then the row says "Hubungi lagi Sel, 29 Des 2026." with "Ubah". There is
  no way back, because the day before may be over and nobody can pick that again.
- **After the button** the row stays where it is, with "Dipindahkan ke Dihubungi, dicatat pukul 10.00."
  and "Batalkan" instead of its buttons, the new stage, and "baru saja" below Waktunya. Row and numbers go when the page is opened again. Coming back
  from WhatsApp in another tab leaves the list as it is, or the next button would suddenly be that of
  somebody else. Only a new day loads it again. The second half of a double click does nothing, in
  the whole list: rows get shorter and longer under the finger. If the answer to a change got lost, it says
  that it may be there already.
- **Nobody to contact:** "Tidak ada yang perlu dihubungi hari ini." With a source or partner: "Tidak
  ada yang perlu dihubungi dengan filter ini." and "Kurangi filternya."
- **No leads at all:** the same as in the list, "Belum ada prospek." and how to add some.

**Detail of a lead**

Cards: Keterangan, Pindahkan tahap, Follow-up, Riwayat, Hapus prospek.

*Pindahkan tahap* has the button to the next stage, "Tidak jadi", and "Tahap atau waktu lain" for the
form as it was. In Penawaran the last one is not there, because the other two are all there is.

| Stage now | Button | What happens |
| --- | --- | --- |
| Baru | "Tandai dihubungi" | Moves at once, with the time of now |
| Dihubungi | "Tandai memenuhi syarat" | The same |
| Memenuhi syarat | "Tandai penawaran dikirim" | The same |
| Penawaran | "Tandai menang" | Opens the form with Menang picked. It asks for the value, as before |
| Menang, Tidak jadi | None | |

- After a move at once there is "Dipindahkan ke Dihubungi, dicatat pukul 10.00." with "Batalkan", which
  asks nothing. The time is there because Respons is built on it: whoever called earlier takes the move
  back and gives the time with "Tahap atau waktu lain". "Cara menghitung" on Respons says so too.
  "Batalkan perpindahan terakhir" in Riwayat stays for later, with its question.
- In Perlu dihubungi "Tandai menang" opens the detail with this form, because a row has no room for a
  field. "Tidak jadi" is only in the detail: a third button per row would be pressed by mistake.
- "Tidak jadi" opens the form with that stage picked. A new lead is still asked "Sudah sempat
  dihubungi?" first.
- Then "Kenapa tidak jadi?", required on the web: "Harga", "Tidak membalas", "Pilih tempat lain", "Di
  luar layanan atau area", "Cuma tanya", "Lainnya". Only Lainnya has a field, "Tulis singkat
  (opsional)", with up to 100 characters. "Tidak membalas" is not there after "Belum", because nobody
  can leave a call unanswered that was never made. In the API and in imports the reason is optional.
- Keterangan of a lost lead has "Alasan tidak jadi", or "belum diisi". It can be filled in or
  corrected later through "Ubah data". There it is optional, so a wrong name in an old lead can be
  corrected without knowing the reason. Aktivitas says that it was changed, not to what.
- Undoing takes the reason away. Whoever loses the lead again is asked again.

*Follow-up* has "Besok", "3 hari lagi", "Seminggu lagi", "Pilih tanggal" and, with a date, "Hapus
tanggal". Each one saves at once.

- There is one date per lead, without a time of day, from today until a year ahead. The card shows it
  as "Sel, 29 Des 2026", with "terlambat 3 hari" if it is over, or "Belum ada tanggal."
- A move takes the date away if it is the day of that move or earlier. The message then goes on: "Janji
  follow-up 24 Des dianggap selesai."
- Won and lost leads have no date and no such card. Winning or losing takes any date away.
- Undoing brings back the date that the move took away, unless a date was picked or removed since.
- Whoever called without moving the stage picks the next date, or removes it and writes a note.

*Riwayat* begins with the field "Catatan" and the button "Simpan catatan", then "Batalkan
perpindahan terakhir". Below them the notes are among the moves, the newest on top. The latest move is
bold, because that is where things stand.

- A lead has up to 200 notes, because every page of it has all of them. A note has up to 1,000
  characters, its author and the time it was written. It is plain text: line
  breaks stay, and addresses are not links.
- "Hapus catatan" asks "Hapus catatan ini?" and says "Tidak bisa dikembalikan." Notes are not edited,
  only deleted and written again. Owners and admins may delete those of others too.
- After a lead was deleted the list says "Prospek Rizal Hutagalung dihapus."
- Notes go with their lead. Aktivitas has "Menghapus catatan di prospek Rizal Hutagalung", never the text.

**Asal prospek**

1. Period, sentence, a chip for the picked source or partner.
2. Sumber: what stands out, then the table with Nama, Prospek, Menang, Nilai menang and the button
   "Filter ini", which becomes "Lepas filter".
3. Mitra: the same, with "Biasanya dihubungi dalam". "Tanpa mitra" has no button.

Menang is "12,5%" with a bar and "12 dari 96". Below 50 leads it is only "2 dari 7", last when
sorted, and the revenue is not compared. If a won lead has no value yet, Nilai menang says how many. Phone: cards with "Urutkan" above and the button at the
bottom.

**Respons**

1. Period, "Filter lain".
2. Biasanya dihubungi dalam, then the difference by waiting time, if it stands out, and right below
   it "Bedanya belum tentu karena cepatnya."
3. Berapa lama prospek menunggu dihubungi, bars or table.
4. Kapan prospek masuk: Hari and Jam paling ramai, then the grid or the table per hour.

**Pengaturan** has an address per section: Usaha, Anggota, Sumber dan mitra, API key, Aktivitas. On
phones the names wrap and are never cut off. Sentences, also for Impor:

- Sumber dan mitra: "Sumber itu asal prospek, mitra itu yang menanganinya."
- API key: "Dipakai formulir situs atau aplikasi lain untuk mengirim prospek ke sini."
- Aktivitas: "Tambah, impor, pindah tahap, dan catatan ada di riwayat tiap prospek."
- Impor: "Satu prospek per baris, simpan sebagai CSV UTF-8."

## 5. What each role sees

| | Owner | Admin | Viewer |
| --- | --- | --- | --- |
| Ringkasan, Asal prospek, Respons, page of weeks | all | all | all |
| Prospek: list, detail, Unduh CSV | all | all | yes, search by name or code only |
| Perlu dihubungi, its count on Ringkasan, older leads | all | all | may read them |
| Notes, follow-up date, reason for losing | read and change | read and change | read |
| Prospek: Tambah, Impor, WhatsApp, move, undo, edit, delete, also all leads of an import | yes | yes | not there |
| Pengaturan: Usaha, Sumber dan mitra, API key, Aktivitas | yes | yes | not in the menu |
| Pengaturan: Anggota | yes | yes, no buttons on owners and their invites | not in the menu |

A viewer has four menu items. All they may read in Pengaturan is the sources and partners, and Asal
prospek has those with their results. `/pengaturan/sumber` still opens for them, read-only and
without the other sections, so old links work. The rest says who may open it, as today.

In Perlu dihubungi a viewer has no columns for WhatsApp and the next stage. In the detail they have no
card Pindahkan tahap and no field for a note. The card Follow-up only has the date, and is not there
without one.

**The demo account** is a viewer and can change nothing. Unlike other viewers it sees these buttons
switched off:

- WhatsApp, in both views and in the detail.
- The button to the next stage, in Perlu dihubungi and in the detail, there with "Tidak jadi".
- "Hubungi lagi nanti" in Perlu dihubungi.
- The choices of Follow-up, also for an open lead without a date, and the field for a note with its
  button. The field is gray and says "Tidak bisa diisi di akun demo."

One sentence per page says why, instead of the one about WhatsApp: "Di akun demo tombolnya dimatikan,
karena prospeknya rekaan dan tidak bisa diubah." Everything else that changes data stays hidden, such
as Tambah, Impor, Ubah data and the page of an import.

## 6. Old addresses

Everything after the `?` comes along unchanged, and the back button skips the old address.

| Old | New |
| --- | --- |
| `/corong` | `/` |
| `/perbandingan` | `/asal-prospek` |
| `/kecepatan`, `/waktu` | `/respons` |
| `/sumber` | `/pengaturan/sumber` |
| `/impor`, `/impor/:importId` | `/prospek/impor`, `/prospek/impor/:importId` |

All others stay, also `/kohort`. Links in the app use the new ones. A `metric` or sort column that is
gone gives the usual one.

## 7. Left for later

Only if real users ask for it:

- Other limits than 7 and 30 days. Both are guesses, and a business that sells houses may need longer.
- Marking many old leads as Tidak jadi at once. Now it is one by one.
- Reading follow-up dates from an import.

Not planned: reminders, notifications and messages that are sent by themselves.
