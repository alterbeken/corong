# What the app is used for

Every page and every block has to help answer one of the questions below, or it is removed. This was
the basis for phase 7a, which rearranged the web app without a database migration. How numbers are
counted is in [analytics.md](analytics.md), who may do what in [authz.md](authz.md).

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
| 1 | Siapa yang belum dibalas? | Several times a day | Open the chat, then move the stage | Prospek, stage Baru |
| 2 | Orang ini sudah sampai mana? | When a customer calls or writes | Search the name, read the history, reply | Prospek, detail |
| 3 | Yang baru masuk dicatat di mana? | Daily, or in batches | Add one, or import a file | Prospek |
| 4 | Berapa yang masuk, berapa yang jadi, nilainya berapa? | Weekly | Know whether it goes well | Ringkasan |
| 5 | Prospek tertahan di mana? | Weekly | Open the held-up leads and follow them up | Ringkasan |
| 6 | Sumber dan mitra mana yang menghasilkan? | Monthly, or before paying for ads | Spend more or less, give leads to another partner | Asal prospek |
| 7 | Kami cukup cepat membalas? Kapan harus ada yang jaga? | Monthly | Plan who is on duty and when | Respons |
| 8 | Prospek yang baru lebih cepat jadi daripada yang dulu? | Once a quarter | See whether a change helped | Menang per minggu masuk |
| 9 | Siapa yang boleh masuk, dari mana prospek dikirim? | Rarely | Invite, connect a form, add a source | Pengaturan |

## 3. What happened to the old pages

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
- The usual period always ends today or less than 30 days ago, so it never compares win rates or
  revenue. An older quarter does.
- Coba demo opens the newest quarter that ended more than 30 days ago. Most of its leads should have
  an outcome by then, so a difference can stand out. A test has to check that one does.

**Ringkasan**

1. Period, "Filter lain", sentence.
2. Prospek masuk, Menang, Nilai menang. Desktop: one row. Phone: two side by side, the value below.
3. Prospek tertahan di mana: key with totals, four bars whose open leads link to the list, the largest
   loss, "Lihat sebagai tabel".
4. Yang menonjol: up to three links such as "Iklan Instagram lebih jarang menang", to the
   sentence with the numbers. Not there if nothing stands out. Desktop: in one row. Phone: below each other.
5. Trend, link "Menang per minggu masuk". Won leads and their value are "per hari masuk".

**Menang per minggu masuk:** link back, period, "Filter lain", three figures, grid or table.
Sentence: "Yang masih kosong, minggunya belum cukup lama."

**Prospek**

1. Tambah prospek and Impor, on phones below the title.
2. Period, Tahap, Cari, "Filter lain", chips.
3. "Urutkan", then the list. Desktop: table. Phone: short cards.
4. How many are shown, "Tampilkan berikutnya", Unduh CSV.

- "Urutkan" has "Terbaru masuk" and "Paling lama menunggu". With the stage Baru the second one is the
  usual order, because question 1 is about whoever waits the longest. It is how long a lead has been
  in its stage. Won and lost leads wait for nothing: they come last, and in a list of only those
  there is nothing to pick.
- "Di tahap ini" says since when a lead is in its stage: "menunggu 3 jam" for a new one, "sejak 12
  hari lalu" for the other open stages, "selesai 3 Nov" for won and lost ones, with the year if it
  is another one. Below it is when the lead came in, "masuk 28 Okt", except for new leads and on
  phones. The time is written as everywhere, such as "1 jam 54 menit".
- The page of an import links to the leads it added, "Lihat prospek dari impor ini". The chip then
  names the file, for viewers only "Dari satu impor", because they may not open imports.
- The WhatsApp button opens `https://wa.me/` and the number in a new tab, without a message. It needs
  a stored number and a role other than viewer: viewers get a masked number, not an empty one. If no
  lead in the list has one, there is no column.
- Without the button the detail says why, at the number: it was never given, it was not kept because
  the setting is off, or it came in before the setting was on. Owners and admins get a link to the
  setting. Viewers only read that the button is for owners and admins.
- The demo account sees the button switched off, with one sentence about why. It never opens a chat:
  the leads are made up, but a made-up number can belong to somebody.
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
- Aktivitas: "Tambah, impor, dan pindah tahap ada di riwayat tiap prospek."
- Impor: "Satu prospek per baris, simpan sebagai CSV UTF-8."

## 5. What each role sees

| | Owner | Admin | Viewer |
| --- | --- | --- | --- |
| Ringkasan, Asal prospek, Respons, page of weeks | all | all | all |
| Prospek: list, detail, Unduh CSV | all | all | yes, search by name or code only |
| Prospek: Tambah, Impor, WhatsApp, move, undo, edit, delete | yes | yes | not there |
| Pengaturan: Usaha, Sumber dan mitra, API key, Aktivitas | yes | yes | not in the menu |
| Pengaturan: Anggota | yes | yes, no buttons on owners and their invites | not in the menu |

A viewer has four menu items. All they may read in Pengaturan is the sources and partners, and Asal
prospek has those with their results. `/pengaturan/sumber` still opens for them, read-only and
without the other sections, so old links work. The rest says who may open it, as today.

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

## 7. Left for phase 7b

- Notes on a lead, a date for the next follow-up, the reason for losing one, a list "Perlu dihubungi"
  and a quick button that moves a lead to its next stage.
