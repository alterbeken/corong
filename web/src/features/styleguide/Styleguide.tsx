import { useState, type ReactNode } from 'react'

import { Button } from '../../components/Button'
import { Change } from '../../components/Change'
import { Confirm } from '../../components/Confirm'
import { EmptyState } from '../../components/EmptyState'
import { FactList } from '../../components/FactList'
import { FileField } from '../../components/FileField'
import { KpiStrip, KpiTile } from '../../components/Kpi'
import { Notice } from '../../components/Notice'
import { PasswordField } from '../../components/PasswordField'
import { SelectField } from '../../components/SelectField'
import { Table, type Column } from '../../components/Table'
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
import { colorPairs, colors, pairRatio, type ColorPair, type Theme } from '../../styles/contrast'

// This page never ships, so its text stays out of the i18n catalog.

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-title font-semibold">{title}</h2>
      {children}
    </section>
  )
}

const colorUses: Record<string, string> = {
  kertas: 'Latar halaman',
  tinta: 'Teks, tombol, periode ini',
  karbon: 'Periode lalu, teks sekunder, garis tabel',
  rangkap: 'Baris hasil dan baris terpilih',
  stempel: 'Memburuk, galat',
  lunas: 'Membaik',
}

function Swatches() {
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
      {[...colors.light].map(([name, hex]) => (
        <li key={name}>
          <div
            className="rounded-nota h-14 border border-karbon"
            style={{ backgroundColor: `var(--color-${name})` }}
          />
          <p className="pt-1 font-semibold">{colorUses[name]}</p>
          <p className="text-label text-karbon">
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
    <span className={passes ? '' : 'text-stempel'}>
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
      metric === wonValue ? (
        metric.previous
      ) : (
        <span className="text-karbon">{metric.previous}</span>
      ),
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
  { name: 'Prospek masuk', count: formatNumber(347), share: '' },
  {
    name: 'Belum dihubungi',
    count: formatSignedNumber(-79),
    share: formatPercent(79 / 347),
  },
  {
    name: 'Belum memenuhi syarat',
    count: formatSignedNumber(-117),
    share: formatPercent(117 / 268),
  },
  {
    name: 'Belum menang, penurunan terbesar',
    count: formatSignedNumber(-87),
    share: formatPercent(87 / 151),
  },
]

const funnelColumns: Column<FunnelLine>[] = [
  { header: 'Tahap', cell: (line) => line.name },
  { header: 'Jumlah', numeric: true, cell: (line) => line.count },
  { header: 'Dari tahap sebelumnya', numeric: true, cell: (line) => line.share },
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
    <main className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-6 sm:px-6">
      <h1 className="text-total font-bold">Panduan gaya Corong</h1>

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
          <p className="text-total font-bold font-stretch-semi-expanded tabular-nums">
            {formatCompactRupiah(186_412_500)}
          </p>
          <p className="text-title font-semibold">Prospek dari Iklan lebih jarang menang</p>
          <p className="max-w-prose">
            Dari 347 prospek yang masuk bulan November, 64 menang. Paling banyak berhenti setelah
            memenuhi syarat, jadi mulai dari penawaran yang belum dibalas.
          </p>
          <p className="text-label text-karbon font-stretch-semi-condensed">
            Median kontak pertama (menit)
          </p>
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
          tombol dan input 36 px, di bawah 768 px menjadi 44 px supaya mudah disentuh.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button>Simpan perubahan</Button>
          <Button variant="secondary">Salin tautan</Button>
          <Button variant="danger">Hapus prospek</Button>
          <Button disabled>Impor 214 prospek</Button>
          <Button busy>Sedang masuk…</Button>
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

      <Section title="Angka utama">
        <p className="max-w-prose">
          Dipisahkan garis, bukan kotak. Perubahan selalu memakai tanda, dan kalimat di bawah angka
          menjelaskan pembandingnya.
        </p>
        <KpiStrip>
          <KpiTile label="Prospek masuk" value={formatNumber(347)}>
            <Change value={formatSignedPercent(35 / 312)} direction="better" /> dari Oktober
          </KpiTile>
          <KpiTile label="Menang" value={formatPercent(64 / 347)}>
            <Change value={formatSignedPercent(-7 / 71)} direction="worse" /> dari Oktober
          </KpiTile>
          <KpiTile label="Nilai menang" value={formatCompactRupiah(186_412_500)}>
            <Change value={formatSignedPercent(0)} direction="same" /> dari Oktober
          </KpiTile>
          <KpiTile label="Median kontak pertama" value="47 menit" />
        </KpiStrip>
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
              { id: 1, time: '3 Nov 2026, 19.42', title: 'Masuk', note: 'Formulir situs' },
              { id: 2, time: '3 Nov 2026, 20.29', title: 'Dihubungi', note: 'Bagus Hidayat' },
              { id: 3, time: '11 Nov 2026, 10.05', title: 'Menang', note: 'Sari Wulandari' },
            ]}
          />
        </div>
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
          tidak bisa dipilih dan tidak ikut terkirim. Teks biru: hanya-baca (readonly), masih bisa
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
          <FileField label="Berkas CSV" hint="Paling besar 10 MB." accept=".csv" />
        </div>
      </Section>

      <Section title="Tabel dan baris hasil">
        <p className="max-w-prose">
          Garis tipis memisahkan baris. Di bawah 640 px baris bisa menjadi kartu dengan label
          abu-abu, kecuali di baris hasil: abu-abu di atas merah muda kurang kontras.
        </p>
        <div className="grid items-start gap-x-12 gap-y-8 pb-4 lg:grid-cols-2">
          <Table
            caption="Ringkasan November"
            columns={metricColumns}
            rows={metrics}
            rowKey={(metric) => metric.name}
            result={wonValue}
            narrow="table"
          />
          <Table
            caption="Prospek berhenti di mana"
            columns={funnelColumns}
            rows={funnelLines}
            rowKey={(line) => line.name}
            result={{
              name: 'Menang',
              count: formatNumber(64),
              share: formatPercent(64 / 151),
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
      </Section>
    </main>
  )
}
