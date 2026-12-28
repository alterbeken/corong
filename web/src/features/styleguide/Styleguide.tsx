import { useState, type ReactNode } from 'react'

import { Button } from '../../components/Button'
import { ButtonLink } from '../../components/ButtonLink'
import { Card } from '../../components/Card'
import { Change } from '../../components/Change'
import { ChartPanel } from '../../components/ChartPanel'
import { CheckboxField } from '../../components/CheckboxField'
import { ChoiceField } from '../../components/ChoiceField'
import { Confirm } from '../../components/Confirm'
import { CopyBlock } from '../../components/CopyBlock'
import { DateTimeField } from '../../components/DateTimeField'
import { EmptyState } from '../../components/EmptyState'
import { FactList } from '../../components/FactList'
import { FileField } from '../../components/FileField'
import { filterBarClass, openedClass } from '../../components/filterBarClass'
import { KpiStrip, KpiTile } from '../../components/Kpi'
import { LineChart, type Point } from '../../components/LineChart'
import { Notice } from '../../components/Notice'
import { PasswordField } from '../../components/PasswordField'
import { segmentClass, segmentsClass } from '../../components/segmentClass'
import { SelectField } from '../../components/SelectField'
import { Table, type Column } from '../../components/Table'
import { TextAreaField } from '../../components/TextAreaField'
import { TextField } from '../../components/TextField'
import { TextLink } from '../../components/TextLink'
import { Timeline } from '../../components/Timeline'
import {
  formatCompactRupiah,
  formatNumber,
  formatPercent,
  formatRupiah,
  formatSignedNumber,
  formatSignedPercent,
} from '../../lib/format'
import { CohortGrid } from '../cohorts/CohortGrid'
import { sourceColors } from '../reference/sourceColors'
import { SourceName } from '../reference/SourceName'
import { HeldUp } from '../reports/HeldUp'
import type { Cohort, Funnel, ResponseTime } from '../reports/queries'
import { SpeedBars } from '../speed/SpeedBars'
import { waitGroups } from '../speed/waits'
import { ArrivalGrid } from '../timing/ArrivalGrid'
import { arrivalsOf } from '../timing/arrivals'
import { colorPairs, colors, pairRatio, type ColorPair, type Theme } from '../../styles/contrast'

// This page never ships, so its text stays out of the i18n catalog.

interface SectionProps {
  title: string
  // For what brings cards of its own.
  bare?: boolean
  children: ReactNode
}

function Section({ title, bare = false, children }: SectionProps) {
  const content = (
    <>
      <h2 className="text-title">{title}</h2>
      {children}
    </>
  )
  return bare ? (
    <section className="flex flex-col gap-4">{content}</section>
  ) : (
    <Card>{content}</Card>
  )
}

const colorUses: Record<string, string> = {
  latar: 'Halaman, kotak di dalam kartu',
  kartu: 'Kartu, input, teks tombol',
  tinta: 'Teks',
  sekunder: 'Teks pendamping',
  redup: 'Keterangan, judul kolom',
  tepi: 'Tepi input, periode sebelumnya',
  garis: 'Garis antar baris',
  lembut: 'Tombol kedua, baris hasil dan terpilih',
  aksen: 'Yang bisa diklik, periode ini',
  hutan: 'Kartu gelap, satu per halaman',
  'hutan-teks': 'Angka di kartu gelap',
  'hutan-redup': 'Keterangan di kartu gelap',
  'corong-1': 'Batang utama',
  'corong-2': 'Batang kedua',
  'corong-3': 'Batang ketiga',
  catatan: 'Catatan soal angka',
  info: 'Pemberitahuan',
  buruk: 'Memburuk, galat',
  galat: 'Latar galat',
  baik: 'Membaik',
}

function Swatches() {
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
      {[...colors.light].map(([name, hex]) => (
        <li key={name}>
          <div
            className="h-14 rounded-unsur border border-garis"
            style={{ backgroundColor: `var(--color-${name})` }}
          />
          <p className="pt-1 font-semibold">{colorUses[name] ?? 'Sumber'}</p>
          <p className="text-label text-redup">
            {name}, {hex}
          </p>
        </li>
      ))}
    </ul>
  )
}

function Ratio({ theme, pair }: { theme: Theme; pair: ColorPair }) {
  const ratio = pairRatio(theme, pair)
  const passes = ratio >= pair.minimum
  // Rounded down, so 4.49 never reads as a passing 4.5.
  const shown = formatNumber(Math.floor(ratio * 10) / 10)
  return (
    <span className={passes ? '' : 'text-buruk'}>
      {shown} {passes ? 'lulus' : 'gagal'}
    </span>
  )
}

const contrastColumns: Column<ColorPair>[] = [
  { header: 'Pemakaian', cell: (pair) => pair.use },
  { header: 'Warna', cell: (pair) => `${pair.text} di atas ${pair.background}` },
  { header: 'Batas (n:1)', numeric: true, cell: (pair) => formatNumber(pair.minimum) },
  {
    header: 'Tema terang (n:1)',
    numeric: true,
    cell: (pair) => <Ratio theme="light" pair={pair} />,
  },
  { header: 'Tema gelap (n:1)', numeric: true, cell: (pair) => <Ratio theme="dark" pair={pair} /> },
]

interface Metric {
  name: string
  current: string
  previous: string
  change: string
  direction: 'better' | 'worse'
}

const metrics: Metric[] = [
  {
    name: 'Prospek masuk',
    current: formatNumber(347),
    previous: formatNumber(312),
    change: formatSignedPercent(35 / 312),
    direction: 'better',
  },
  {
    name: 'Dihubungi',
    current: formatNumber(268),
    previous: formatNumber(251),
    change: formatSignedPercent(17 / 251),
    direction: 'better',
  },
  {
    name: 'Memenuhi syarat',
    current: formatNumber(151),
    previous: formatNumber(149),
    change: formatSignedPercent(2 / 149),
    direction: 'better',
  },
  {
    name: 'Menang',
    current: formatNumber(64),
    previous: formatNumber(71),
    change: formatSignedPercent(-7 / 71),
    direction: 'worse',
  },
  {
    name: 'Kontak pertama (menit)',
    current: formatNumber(47),
    previous: formatNumber(38),
    change: `${formatSignedNumber(9)} lambat`,
    direction: 'worse',
  },
]

const wonValue: Metric = {
  name: 'Nilai menang',
  current: formatCompactRupiah(186_412_500),
  previous: formatCompactRupiah(171_938_000),
  change: formatSignedPercent(186_412_500 / 171_938_000 - 1),
  direction: 'better',
}

const metricColumns: Column<Metric>[] = [
  { header: 'Ukuran', cell: (metric) => metric.name },
  { header: 'Nov', numeric: true, cell: (metric) => metric.current },
  {
    header: 'Okt',
    numeric: true,
    cell: (metric) =>
      metric === wonValue ? metric.previous : <span className="text-redup">{metric.previous}</span>,
  },
  {
    header: 'Selisih',
    numeric: true,
    cell: (metric) => <Change value={metric.change} direction={metric.direction} />,
  },
]

interface FunnelLine {
  name: string
  count: string
  share: string
}

const funnelLines: FunnelLine[] = [
  { name: 'Prospek masuk', count: formatNumber(347), share: formatPercent(1) },
  { name: 'Dihubungi', count: formatNumber(268), share: formatPercent(268 / 347) },
  { name: 'Memenuhi syarat', count: formatNumber(151), share: formatPercent(151 / 347) },
  { name: 'Penawaran', count: formatNumber(102), share: formatPercent(102 / 347) },
]

const funnelColumns: Column<FunnelLine>[] = [
  { header: 'Tahap', cell: (line) => line.name },
  { header: 'Sampai tahap ini', numeric: true, cell: (line) => line.count },
  { header: 'Dari semua prospek', numeric: true, cell: (line) => line.share },
]

interface Lead {
  name: string
  service: string
  source: string
  stage: string
  value: number
}

const leads: Lead[] = [
  {
    name: 'Wahyu Prasetyo',
    service: 'Servis AC mobil',
    source: 'WhatsApp',
    stage: 'Dihubungi',
    value: 1_275_000,
  },
  {
    name: 'Ni Luh Sukmawati',
    service: 'Ganti kampas rem',
    source: 'Referral',
    stage: 'Menang',
    value: 684_500,
  },
  {
    name: 'Rizal Hutagalung',
    service: 'Cat ulang bodi',
    source: 'Iklan',
    stage: 'Memenuhi syarat',
    value: 11_830_000,
  },
]

const leadColumns: Column<Lead>[] = [
  { header: 'Nama', cell: (lead) => lead.name },
  { header: 'Layanan', cell: (lead) => lead.service },
  { header: 'Sumber', cell: (lead) => lead.source },
  { header: 'Tahap', cell: (lead) => lead.stage },
  { header: 'Nilai (Rp)', numeric: true, cell: (lead) => formatNumber(lead.value) },
]

const weekly: [string, number, number][] = [
  ['2 Nov', 11, 9],
  ['3 Nov', 17, 12],
  ['4 Nov', 13, 14],
  ['5 Nov', 8, 11],
  ['6 Nov', 14, 10],
  ['7 Nov', 23, 16],
  ['8 Nov', 19, 18],
]

const trend: Point[] = weekly.map(([label, value, previous], index) => ({
  label,
  title: `${label} 2026`,
  value,
  previousLabel: `${String(26 + index)} Okt`,
  previousTitle: `${String(26 + index)} Okt 2026`,
  previous,
}))

const trendColumns: Column<Point>[] = [
  { header: 'Tanggal', cell: ({ title }) => title },
  { header: 'Periode ini', numeric: true, cell: ({ value }) => formatNumber(value ?? 0) },
  { header: 'Sebelumnya', numeric: true, cell: ({ previous }) => formatNumber(previous ?? 0) },
]

const funnelOf = (from: string, to: string, reached: number[], lost: number[]): Funnel => ({
  from,
  to,
  lost: lost.reduce((sum, one) => sum + one, 0),
  stages: (['new', 'contacted', 'qualified', 'proposal', 'won'] as const).map((stage, index) => {
    const here = reached[index] ?? 0
    const before = reached[index - 1]
    return {
      stage,
      reached: here,
      from_previous: before === undefined ? null : here / before,
      from_first: here / (reached[0] ?? 1),
      lost_here: lost[index] ?? 0,
      open_here: stage === 'won' ? 0 : here - (reached[index + 1] ?? 0) - (lost[index] ?? 0),
    }
  }),
})

const november = funnelOf('2026-11-01', '2026-11-30', [347, 268, 151, 102, 64], [12, 71, 23, 19])

const waits = [0, 300, 900, 3600, 14_400, 86_400]
const waited = (period: Funnel, missing: number, groups: [number, number][]): ResponseTime => ({
  from: period.from,
  to: period.to,
  leads: groups.reduce((sum, [count]) => sum + count, missing),
  not_contacted: missing,
  lost_without_contact: 0,
  median_seconds: null,
  p90_seconds: null,
  buckets: groups.map(([count, won], index) => ({
    from_seconds: waits[index] ?? 0,
    to_seconds: waits[index + 1] ?? null,
    leads: count,
    won,
    lost: Math.floor((count - won) / 2),
    win_rate: won / count,
  })),
})
const waitedNow: [number, number][] = [
  [31, 12],
  [42, 14],
  [71, 19],
  [63, 12],
  [44, 6],
  [17, 1],
]

const arrived = arrivalsOf({
  from: november.from,
  to: november.to,
  cells: [6, 4, 3, 4, 5, 9, 7].flatMap((busy, day) =>
    Array.from({ length: 24 }, (_, hour) => ({
      weekday: day + 1,
      hour,
      leads: hour < 7 ? 0 : Math.round((busy * (hour % 12)) / 7),
    })),
  ),
})

const week = (start: string, end: string, leads: number, won: number, old: boolean): Cohort => {
  const within = (count: number, ready: boolean) => ({ count, share: ready ? count / leads : null })
  return {
    start,
    end,
    leads,
    won_7d: within(won, true),
    won_14d: within(won * 2, true),
    won_30d: within(won * 3, old),
  }
}

const settled = { error: null, errorUpdateCount: 0, isFetching: false, refetch: () => undefined }

function StyleguideCharts() {
  const chart = (points: Point[]) => (
    <LineChart
      title="Prospek masuk per hari"
      points={points}
      current="2 – 8 Nov 2026"
      previous="26 Okt – 1 Nov 2026"
      axis={{ whole: true, format: formatNumber }}
      format={formatNumber}
    />
  )
  const panel = {
    loading: 'Memuat angka per waktu…',
    empty: (points: Point[]) =>
      points.length === 0 ? (
        <EmptyState title="Belum ada angka untuk grafik ini.">
          <p>Pilih periode lain, atau kurangi filternya.</p>
        </EmptyState>
      ) : undefined,
    chart,
    table: (points: Point[]) => (
      <Table
        caption="Prospek masuk per hari"
        columns={trendColumns}
        rows={points}
        rowKey={({ title }) => title}
        narrow="table"
      />
    ),
  }
  return (
    <div className="grid items-start gap-4.5 lg:grid-cols-2">
      <ChartPanel {...panel} title="Prospek masuk per hari" query={{ ...settled, data: trend }} />
      <ChartPanel {...panel} title="Keadaan kosong" query={{ ...settled, data: [] }} />
      <ChartPanel
        {...panel}
        title="Sedang memuat"
        query={{ ...settled, data: undefined, isFetching: true }}
      />
      <ChartPanel
        {...panel}
        title="Gagal dimuat"
        query={{ ...settled, data: undefined, error: new Error(), errorUpdateCount: 1 }}
      />
    </div>
  )
}

function StyleguideRowsTable() {
  const [picked, setPicked] = useState('')
  const [highestFirst, setHighestFirst] = useState(true)
  const byValue = [...leads].sort((a, b) => (highestFirst ? b.value - a.value : a.value - b.value))
  return (
    <Table
      caption="Prospek, bisa diurutkan dan difilter"
      columns={[
        ...leadColumns.map((column) =>
          column.numeric === true
            ? {
                ...column,
                sort: {
                  direction: highestFirst ? ('desc' as const) : ('asc' as const),
                  toggle: () => {
                    setHighestFirst(!highestFirst)
                  },
                },
              }
            : column,
        ),
        {
          header: 'Filter',
          action: true,
          cell: ({ name }: (typeof leads)[number]) => (
            <Button
              variant={name === picked ? 'primary' : 'secondary'}
              onClick={() => {
                setPicked(name === picked ? '' : name)
              }}
            >
              {name === picked ? 'Lepas filter' : 'Filter ini'}{' '}
              <span className="sr-only">{name}</span>
            </Button>
          ),
        },
      ]}
      rows={byValue}
      rowKey={(lead) => lead.name}
      isMarked={({ name }) => name === picked}
    />
  )
}

const sourceNames = ['Iklan Instagram', 'WhatsApp', 'Formulir situs', 'Rekomendasi pelanggan']

function StyleguideFilter() {
  const [open, setOpen] = useState(false)
  const [number, setNumber] = useState(4)
  return (
    <div className="rounded-kartu bg-latar p-3">
      <div className={filterBarClass}>
        <div className={`${segmentsClass} bg-latar`}>
          {[1, 2, 3, 4].map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={one === number}
              className={segmentClass(one === number)}
              onClick={() => {
                setNumber(one)
              }}
            >
              Q{one}
            </button>
          ))}
        </div>
        <Button
          variant="secondary"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open)
          }}
        >
          Filter lain, 1 aktif
        </Button>
        {open && (
          <p className={`w-full ${openedClass}`}>Di ponsel yang dibuka jadi kartu sendiri.</p>
        )}
      </div>
    </div>
  )
}

// Behind a button, because it would take the focus when the page opens.
function StyleguideConfirm() {
  const [open, setOpen] = useState(false)
  const close = () => {
    setOpen(false)
  }
  return (
    <>
      <div>
        <Button
          variant="secondary"
          onClick={() => {
            setOpen(true)
          }}
        >
          Tampilkan konfirmasi
        </Button>
      </div>
      {open && (
        <Confirm
          question="Hapus prospek Rizal Hutagalung?"
          action="Hapus prospek"
          cancel="Batal"
          tone="danger"
          onConfirm={close}
          onCancel={close}
        >
          <p>Riwayatnya ikut terhapus dan tidak bisa dikembalikan.</p>
        </Confirm>
      )}
    </>
  )
}

export default function Styleguide() {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4.5 px-4 py-6 sm:px-6">
      <h1 className="text-judul">Panduan gaya Corong</h1>

      <Section title="Warna">
        <Swatches />
        <Table
          caption="Kontras teks dan garis tepi"
          columns={contrastColumns}
          rows={[...colorPairs]}
          rowKey={(pair) => pair.use}
        />
      </Section>

      <Section title="Huruf dan angka">
        <div className="flex flex-col gap-3">
          <p className="text-utama tabular-nums">{formatCompactRupiah(186_412_500)}</p>
          <p className="text-title">Prospek dari Iklan lebih jarang menang</p>
          <p className="max-w-prose">
            Dari 347 prospek yang masuk bulan November, 64 menang. Paling banyak tidak jadi setelah
            memenuhi syarat, jadi mulai dari penawaran yang belum dibalas.
          </p>
          <p className="text-label text-redup">Biasanya dihubungi dalam</p>
        </div>
        <ul className="w-fit text-right tabular-nums">
          {[111_111_111, 186_412_500, 74_909_000, 8_888_888].map((amount) => (
            <li key={amount}>{formatRupiah(amount)}</li>
          ))}
        </ul>
      </Section>

      <Section title="Tombol">
        <p className="max-w-prose">
          Garis putus-putus berarti tombol nonaktif, atau pekerjaannya sedang berjalan. Tinggi
          tombol dan input 40 px, di bawah 768 px menjadi 44 px supaya mudah disentuh.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button>Simpan perubahan</Button>
          <Button variant="secondary">Salin tautan</Button>
          <Button variant="danger">Hapus prospek</Button>
          <Button variant="text">Batalkan</Button>
          <Button disabled>Impor 214 prospek</Button>
          <Button busy>Sedang masuk…</Button>
          <ButtonLink to="/styleguide">Tautan utama</ButtonLink>
        </div>
        <p>
          Tautan di dalam kalimat:{' '}
          <TextLink inline to="/styleguide">
            buka panduan gaya
          </TextLink>
          .
        </p>
      </Section>

      <Section title="Konfirmasi">
        <p className="max-w-prose">
          Muncul di tempat tombolnya ditekan dan langsung mendapat fokus. Tombol merah hanya untuk
          yang menghapus, dan tulisannya menyebut apa yang dihapus.
        </p>
        <StyleguideConfirm />
      </Section>

      <Section title="Angka utama" bare>
        <p className="max-w-prose">
          Satu kartu per angka. Yang gelap hanya satu per halaman, untuk angka yang harus dilihat
          duluan. Perubahan selalu memakai tanda, dan kalimat di bawahnya menyebut pembandingnya.
        </p>
        <KpiStrip>
          <KpiTile main label="Nilai menang" value={formatCompactRupiah(186_412_500)}>
            3 yang menang belum diisi nilainya
          </KpiTile>
          <KpiTile label="Menang" value={formatPercent(64 / 347)}>
            <Change value={formatSignedPercent(-7 / 71)} direction="worse" /> dari Oktober
          </KpiTile>
          <KpiTile label="Prospek masuk" value={formatNumber(347)}>
            <Change value={formatSignedPercent(35 / 312)} /> dari Oktober
          </KpiTile>
        </KpiStrip>
      </Section>

      <Section title="Grafik" bare>
        <p className="max-w-prose">
          Periode ini garis hijau penuh, periode sebelumnya abu-abu putus-putus. Hanya puncaknya
          yang diberi angka. Setiap grafik bisa dibaca sebagai tabel dan punya keadaan memuat,
          kosong, dan gagal. Dengan keyboard, tanda panah kiri dan kanan berpindah titik.
        </p>
        <StyleguideCharts />
        <Card as="div">
          <p className="max-w-prose">
            Corong menunjukkan yang tertahan, bukan yang lolos. Warna kuat untuk yang masih jalan,
            warna pucat untuk yang tidak jadi, dan kedua angkanya selalu tertulis. Angka yang masih
            jalan membuka daftar prospeknya.
          </p>
          <HeldUp
            funnel={november}
            filters={{ from: november.from, to: november.to }}
            today={november.to}
          />
          <p className="max-w-prose">Dua ukuran ditulis berdampingan, tidak di dua sumbu.</p>
          <SpeedBars groups={waitGroups(waited(november, 79, waitedNow))} />
          <p className="max-w-prose">
            Kepadatan memakai satu warna dari muda ke tua, dan setiap kotak tetap menulis angkanya.
            Hari dibagi empat, per jamnya ada di tabel.
          </p>
          <ArrivalGrid arrivals={arrived} />
          <p className="max-w-prose">
            Yang belum bisa diukur memakai garis putus-putus dan tanggal terisinya, bukan 0%.
          </p>
          <CohortGrid
            weeks={[
              week('2026-11-02', '2026-11-08', 91, 6, true),
              week('2026-11-09', '2026-11-15', 87, 4, false),
            ]}
            weekLabel={({ start }) => (start === '2026-11-02' ? '2–8 Nov' : '9–15 Nov')}
          />
        </Card>
      </Section>

      <Section title="Fakta dan riwayat">
        <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-2">
          <FactList
            facts={[
              { label: 'Sumber', value: 'Iklan Instagram' },
              { label: 'Mitra', value: 'Tukang Pak Darma' },
              { label: 'Nilai', value: formatRupiah(11_830_000) },
            ]}
          />
          <Timeline
            label="Riwayat contoh"
            entries={[
              {
                id: 4,
                time: '12 Nov 2026, 08.17',
                title: 'Baru bisa mulai minggu depan.',
                note: 'catatan Bagus Hidayat',
                aside: true,
              },
              { id: 3, time: '11 Nov 2026, 10.05', title: 'Menang', note: 'Sari Wulandari' },
              { id: 2, time: '3 Nov 2026, 20.29', title: 'Dihubungi', note: 'Bagus Hidayat' },
              { id: 1, time: '3 Nov 2026, 19.42', title: 'Masuk', note: 'Formulir situs' },
            ]}
          />
        </div>
      </Section>

      <Section title="Sumber">
        <p className="max-w-prose">
          Warna sumber sama di semua halaman, menurut urutan sumbernya dibuat. Mengganti nama tidak
          mengganti warnanya. Kotaknya hanya pendamping, jadi namanya selalu ikut.
        </p>
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          {[...sourceColors(sourceNames.map((id) => ({ id })))].map(([name, color]) => (
            <li key={name}>
              <SourceName name={name} color={color} />
            </li>
          ))}
          <li>
            <SourceName name="Belum diketahui warnanya" color={undefined} />
          </li>
        </ul>
      </Section>

      <Section title="Kartu catatan" bare>
        <div className="grid items-start gap-4.5 lg:grid-cols-2">
          <Card as="div" tone="note">
            <p>79 prospek belum dihubungi. Paling lama sudah menunggu 4 hari.</p>
          </Card>
          <Card as="div" tone="info">
            <p>12 baris tidak punya jam, jadi masuk di jam 00.00.</p>
          </Card>
        </div>
      </Section>

      <Section title="Penyaring">
        <p className="max-w-prose">
          Di bawah 768 px penyaring dilipat di balik satu tombol yang menyebut berapa yang aktif.
          Pilihan pendek berdampingan dalam satu kotak, dan yang dipilih berwarna penuh.
        </p>
        <StyleguideFilter />
      </Section>

      <Section title="Pemberitahuan">
        <Notice>Sesi Anda sudah berakhir. Masuk lagi untuk melanjutkan.</Notice>
        <Notice tone="error">Email atau kata sandi salah.</Notice>
      </Section>

      <Section title="Keadaan kosong">
        <EmptyState title="Belum ada prospek dari Iklan bulan ini.">
          <p>Pilih sumber lain, atau perpanjang rentang tanggalnya.</p>
        </EmptyState>
      </Section>

      <Section title="Input">
        <p className="max-w-prose">
          Garis putus-putus berarti isinya tidak bisa diubah. Teks abu-abu: nonaktif (disabled),
          tidak bisa dipilih dan tidak ikut terkirim. Teks gelap: hanya-baca (readonly), masih bisa
          disalin dan tetap terkirim.
        </p>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <TextField label="Nama usaha" defaultValue="Bengkel Sari Motor" />
          <TextField
            label="Cari prospek"
            type="search"
            placeholder="Nama atau nomor telepon"
            hint="Minimal 3 huruf."
          />
          <TextField
            label="Nomor WhatsApp"
            type="tel"
            defaultValue="0812-77"
            error="Nomor terlalu pendek. Tulis 10 sampai 13 angka."
          />
          <TextField label="Zona waktu" defaultValue="Asia/Makassar" hint="Nonaktif." disabled />
          <TextField
            label="Kode usaha"
            defaultValue="bengkel-sari-motor"
            hint="Hanya-baca."
            readOnly
          />
          <PasswordField label="Kata sandi" defaultValue="kopi tubruk pagi" />
          <TextAreaField
            label="Catatan"
            defaultValue="Minta dihitung ulang tanpa plafon."
            hint="Kotaknya ikut memanjang."
          />
          <SelectField
            label="Sumber"
            placeholder="Semua sumber"
            options={[
              { value: 'wa', label: 'WhatsApp' },
              { value: 'ig', label: 'Iklan Instagram' },
            ]}
          />
          <SelectField
            label="Mitra"
            placeholder="Pilih mitra"
            options={[{ value: 'darma', label: 'Tukang Pak Darma' }]}
            error="Pilih salah satu."
          />
          <FileField label="Berkas CSV" hint="Paling besar 4 MB." accept=".csv" />
          <CheckboxField
            label="Simpan nomor telepon prospek"
            hint="Berlaku untuk prospek yang masuk setelah ini."
            defaultChecked
          />
          <DateTimeField
            label="Masuk kapan (opsional)"
            hint="Kosongkan kalau masuknya sekarang. Pakai jam WITA (Makassar)."
            timeZone="Asia/Makassar"
          />
          <ChoiceField
            label="Sudah sempat dihubungi?"
            name="dihubungi"
            options={[
              { value: 'yes', label: 'Ya' },
              { value: 'no', label: 'Belum' },
            ]}
            error="Pilih salah satu."
          />
        </div>
      </Section>

      <Section title="Teks untuk disalin">
        <CopyBlock label="API key" text="corong_k7f2mq9x_0000contohsaja0000contohsaja0000" />
      </Section>

      <Section title="Tabel dan baris hasil">
        <p className="max-w-prose">
          Garis tipis memisahkan baris. Di bawah 768 px baris ditumpuk, dengan nama kolom di depan
          setiap isinya.
        </p>
        <div className="grid items-start gap-x-12 gap-y-8 pb-4 lg:grid-cols-2">
          <Table
            caption="Ringkasan November"
            columns={metricColumns}
            rows={metrics}
            rowKey={(metric) => metric.name}
            result={wonValue}
          />
          <Table
            caption="Prospek per tahap"
            columns={funnelColumns}
            rows={funnelLines}
            rowKey={(line) => line.name}
            result={{
              name: 'Menang',
              count: formatNumber(64),
              share: formatPercent(64 / 347),
            }}
            narrow="table"
          />
        </div>
        <Table
          caption="Prospek terbaru"
          columns={leadColumns}
          rows={leads}
          rowKey={(lead) => lead.name}
        />
        <p className="max-w-prose">
          Judul kolom yang bergaris bawah mengurutkan, segitiga menunjukkan arahnya. Tombol di ujung
          baris memilihnya, dan baris yang terpilih berwarna.
        </p>
        <StyleguideRowsTable />
        <p className="max-w-prose">
          Di ponsel, daftar panjang memakai kartu pendek: nama dan tombolnya, lalu satu baris di
          bawahnya. Kolom lain ada di halaman detail.
        </p>
        <Table
          caption="Prospek, kartu pendek"
          columns={leadColumns.map((column) => ({ ...column, short: column.header === 'Tahap' }))}
          rows={leads}
          rowKey={(lead) => lead.name}
          narrow="short"
        />
        <p className="max-w-prose">
          Kalau satu baris punya dua tombol, kartunya lebih tinggi dan tombolnya di baris sendiri.
        </p>
        <Table
          caption="Prospek, kartu dengan dua tombol"
          columns={[
            ...leadColumns.map((column) => ({ ...column, short: column.header === 'Tahap' })),
            {
              header: 'Tindakan',
              action: true,
              cell: () => (
                <span className="flex flex-wrap gap-2">
                  <Button variant="secondary">WhatsApp</Button>
                  <Button variant="secondary">Tandai dihubungi</Button>
                </span>
              ),
            },
          ]}
          rows={leads}
          rowKey={(lead) => lead.name}
          narrow="tall"
        />
      </Section>
    </main>
  )
}
