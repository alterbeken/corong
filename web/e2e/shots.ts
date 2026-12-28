// Saves full-page screenshots to web/.shots and fails if a page is wider than
// the screen, throws, or falls back to a system font. The API is played by this
// script, so no database is needed. With names after it, only pages whose name
// starts with one of them: npm run shots -- ringkasan kohort
import { chromium, type Page } from '@playwright/test'
import { createServer } from 'vite'

import { forPeriod } from './playedPeriod.ts'

interface Shot {
  name: string
  path: string
  signedIn?: boolean
  // As on a server that shows the demo and takes no registrations.
  demo?: boolean
  // API paths that start like this answer 500, or do not answer at all.
  broken?: string
  pending?: string
  // With names of 100 characters and numbers a thousand times larger.
  stretched?: boolean
  // Answers that differ from the usual ones.
  answers?: Record<string, unknown>
  // The first lead came in during the period before, so that is not compared with.
  begun?: boolean
  // The moment it is looked at, instead of the usual one.
  at?: string
  // Brings the page into the state to show.
  prepare?: (page: Page) => Promise<void>
}

const table = (page: Page) => page.getByRole('table').first().waitFor()

// It tries a few times before it gives up.
const failed = (page: Page) => page.getByRole('button', { name: 'Coba lagi' }).first().waitFor()

// Folded away on phones only.
const openPeriod = async (page: Page) => {
  const open = page.getByRole('button', { name: /^Periode/ })
  if (await open.isVisible()) await open.click()
}

const asTables = async (page: Page) => {
  const open = page.getByRole('button', { name: 'Lihat sebagai tabel' })
  await open.first().waitFor()
  while ((await open.count()) > 0) await open.first().click()
}

// The code of the chart only loads once it is almost on the screen.
const chart = async (page: Page) => {
  await page.locator('section', { hasText: 'Lihat sebagai tabel' }).last().scrollIntoViewIfNeeded()
  await page.locator('.recharts-line-curve').first().waitFor()
  await page.evaluate('window.scrollTo(0, 0)')
}

const openForm = (page: Page) => page.getByRole('button', { name: 'Tahap atau waktu lain' }).click()

// Goes before the usual answers from now on.
const refuse = (page: Page, path: string, status: number, headers: object, problem: object) =>
  page.route(`**${path}*`, (route) =>
    route.fulfill({
      status,
      headers: { 'Content-Type': 'application/problem+json', ...headers },
      body: JSON.stringify({ type: 'about:blank', title: '', status, ...problem }),
    }),
  )

// The day the pages are looked at, noon in Jakarta.
const now = '2026-11-30T05:00:00Z'
const adsId = '0197a1c0-0000-7000-8000-0000000000a2'

const november = { from: '2026-11-01', to: '2026-11-30' }
const october = { from: '2026-10-02', to: '2026-10-31' }

const funnel = (period: typeof november, reached: number[], lost: number[]) => ({
  ...period,
  lost: lost.reduce((sum, one) => sum + one, 0),
  stages: ['new', 'contacted', 'qualified', 'proposal', 'won'].map((stage, index) => {
    const here = reached[index] ?? 0
    const before = reached[index - 1]
    return {
      stage,
      reached: here,
      from_previous: before ? here / before : null,
      from_first: reached[0] ? here / reached[0] : null,
      lost_here: lost[index] ?? 0,
      open_here: stage === 'won' ? 0 : here - (reached[index + 1] ?? 0) - (lost[index] ?? 0),
    }
  }),
})

const overview = {
  leads: 347,
  contacted: 268,
  qualified: 151,
  won: 64,
  lost: 125,
  contacted_rate: 268 / 347,
  qualified_rate: 151 / 347,
  win_rate: 64 / 347,
  closed_win_rate: 64 / 189,
  revenue_idr: 186_412_500,
  won_without_value: 3,
  won_in_period: { leads: 71, revenue_idr: 214_500_000, without_value: 2 },
  median_seconds_to_contact: 47 * 60,
}

// What every report says besides its numbers.
const reportOf = { timezone: 'Asia/Jakarta', first_lead_at: '2025-06-26T03:00:00Z' }

const waits = [0, 300, 900, 3600, 14_400, 86_400]

const responseTime = (
  period: typeof november,
  leads: number[],
  won: number[],
  missing: number,
  median: number | null,
  p90: number | null,
) => ({
  ...period,
  leads: leads.reduce((sum, one) => sum + one, missing),
  not_contacted: missing,
  // As many as in the funnel.
  lost_without_contact: Math.min(missing, period === october ? 9 : 12),
  median_seconds: median,
  p90_seconds: p90,
  buckets: waits.map((from, index) => ({
    from_seconds: from,
    to_seconds: waits[index + 1] ?? null,
    leads: leads[index] ?? 0,
    won: won[index] ?? 0,
    lost: Math.floor(((leads[index] ?? 0) - (won[index] ?? 0)) / 2),
    win_rate: leads[index] ? (won[index] ?? 0) / leads[index] : null,
  })),
})

const row = (
  id: string | null,
  name: string | null,
  leads: number,
  won: number,
  lost: number,
  revenue: number,
  median: number | null,
  withoutValue = 0,
) => ({
  id,
  name,
  leads,
  share: leads / 347,
  contacted: median === null ? 0 : Math.max(won, Math.round(leads * 0.8)),
  won,
  lost,
  win_rate: won / leads,
  closed_win_rate: won + lost === 0 ? null : won / (won + lost),
  revenue_idr: revenue,
  won_without_value: withoutValue,
  median_seconds_to_contact: median,
})

const breakdown = {
  source: {
    current: [
      row('a4', 'WhatsApp', 141, 31, 38, 84_275_000, 1_380, 2),
      row(adsId, 'Iklan Instagram', 118, 9, 61, 21_640_500, 9_720, 1),
      row('a3', 'Rekomendasi pelanggan', 57, 22, 11, 74_909_000, 2_460),
      row('a1', 'Formulir situs', 31, 2, 15, 5_588_000, 71_400),
    ],
    previous: [
      row(adsId, 'Iklan Instagram', 127, 14, 66, 30_115_000, 7_980),
      row('a4', 'WhatsApp', 119, 32, 35, 79_350_000, 1_500),
      row('a3', 'Rekomendasi pelanggan', 66, 25, 14, 62_473_000, 2_460),
    ],
  },
  partner: {
    current: [
      row('b1', 'Tukang Pak Darma', 163, 37, 49, 98_120_000, 1_740, 3),
      row(null, null, 128, 13, 58, 33_792_500, 11_220),
      row('b2', 'Bangun Selaras Interior Nusantara', 56, 14, 18, 54_500_000, null),
    ],
    previous: [
      row('b1', 'Tukang Pak Darma', 149, 39, 44, 91_438_000, 1_980),
      row(null, null, 104, 15, 47, 28_000_000, 8_040),
      row('b2', 'Bangun Selaras Interior Nusantara', 59, 17, 24, 52_500_000, 3_300),
    ],
  },
}

// Quiet at night, busy after work, and busier towards the weekend.
const heatmap = (period: typeof november, days: number[]) => ({
  ...period,
  cells: days.flatMap((day, index) =>
    [1, 0, 0, 0, 0, 1, 2, 4, 7, 10, 10, 9, 7, 8, 8, 8, 8, 8, 9, 13, 15, 12, 7, 3].map(
      (often, hour) => ({
        weekday: index + 1,
        hour,
        leads: Math.round((often * day * (3 + ((index + 2 * hour) % 3))) / 24),
      }),
    ),
  ),
})

const cohorts = (
  period: typeof november,
  weeks: [start: string, end: string, leads: number, won: number[], old: number][],
) => ({
  ...period,
  cohorts: weeks.map(([start, end, leads, won, old]) => {
    const within = (index: number) => ({
      count: won[index] ?? 0,
      share: index < old && leads > 0 ? (won[index] ?? 0) / leads : null,
    })
    return { start, end, leads, won_7d: within(0), won_14d: within(1), won_30d: within(2) }
  }),
})

const breakdownReport = ({ current, previous }: typeof breakdown.source) => ({
  ...reportOf,
  current: { ...november, items: current },
  previous: { ...october, items: previous },
})

const days = (first: string, values: (number | null)[]) =>
  values.map((value, index) => {
    const day = new Date(Date.parse(first) + index * 86_400_000).toISOString().slice(0, 10)
    return { start: day, end: day, value }
  })

const zeros = Array.from({ length: 30 }, () => 0)

const noLeads = { items: [], next_cursor: null }

const nothingYet = {
  '/api/v1/analytics/overview': {
    ...reportOf,
    current: {
      ...november,
      leads: 0,
      contacted: 0,
      qualified: 0,
      won: 0,
      lost: 0,
      contacted_rate: null,
      qualified_rate: null,
      win_rate: null,
      closed_win_rate: null,
      revenue_idr: 0,
      won_without_value: 0,
      won_in_period: { leads: 0, revenue_idr: 0, without_value: 0 },
      median_seconds_to_contact: null,
    },
    previous: { ...overview, ...october },
  },
  '/api/v1/analytics/funnel': {
    ...reportOf,
    current: funnel(november, [0, 0, 0, 0, 0], []),
    previous: funnel(october, [0, 0, 0, 0, 0], []),
  },
  '/api/v1/analytics/response-time': {
    ...reportOf,
    current: responseTime(november, [], [], 0, null, null),
    previous: responseTime(october, [], [], 0, null, null),
  },
  '/api/v1/analytics/heatmap': {
    ...reportOf,
    current: heatmap(november, [0, 0, 0, 0, 0, 0, 0]),
    previous: heatmap(october, [0, 0, 0, 0, 0, 0, 0]),
  },
  '/api/v1/analytics/cohorts': {
    ...reportOf,
    current: cohorts(november, [['2026-11-01', '2026-11-30', 0, [], 3]]),
    previous: cohorts(october, [['2026-10-02', '2026-10-31', 0, [], 3]]),
  },
  '/api/v1/analytics/breakdown?by=source': breakdownReport({ current: [], previous: [] }),
  '/api/v1/analytics/breakdown?by=partner': breakdownReport({ current: [], previous: [] }),
  '/api/v1/analytics/timeseries': {
    ...reportOf,
    current: { ...november, buckets: days(november.from, zeros) },
    previous: { ...october, buckets: days(october.from, zeros) },
  },
}

const lead = {
  id: '0197a1c0-0000-7000-8000-0000000000c1',
  external_id: 'WEB-1047',
  contact_name: 'Rizal Hutagalung',
  contact_phone: '6281234567890',
  source: { id: adsId, name: 'Iklan Instagram' },
  partner: { id: 'b1', name: 'Tukang Pak Darma' },
  value_idr: 11_830_000,
  stage: 'contacted',
  created_at: '2026-11-03T12:42:00Z',
  first_contacted_at: '2026-11-03T13:29:00Z',
  closed_at: null,
  stage_since: '2026-11-03T13:29:00Z',
  follow_up_on: '2026-12-02',
}

const arrival = [
  {
    id: 1,
    stage_to: 'new',
    occurred_at: '2026-11-03T12:42:00Z',
    actor_kind: 'import',
    actor_name: 'november.csv',
    value_idr: null,
  },
]

// The other way to look at the list. It is Monday 30 November.
const waiting = (id: string, contact_name: string, own: object) => ({
  ...lead,
  id,
  contact_name,
  ...own,
})
const asNew = (created_at: string) => ({
  stage: 'new',
  created_at,
  stage_since: created_at,
  first_contacted_at: null,
  follow_up_on: null,
})
const toContact = {
  items: [
    {
      group: 'due',
      last_activity_at: null,
      last_note: {
        text: 'Minta dikirimi contoh warna cat dulu, suaminya mau lihat. Setelah itu baru bicara harga dan kapan tukangnya bisa datang ke rumah.',
        created_at: '2026-11-20T04:00:00Z',
      },
      lead: waiting('11', 'Dewi Lubis', { stage: 'qualified', follow_up_on: '2026-11-27' }),
    },
    {
      group: 'due',
      last_activity_at: null,
      lead: waiting('12', 'Rizal Hutagalung', { follow_up_on: '2026-11-30' }),
    },
    {
      group: 'new',
      last_activity_at: null,
      lead: waiting('13', 'Ayu Anggraini Kusumawardhani', asNew('2026-11-24T06:30:00Z')),
    },
    {
      group: 'new',
      last_activity_at: null,
      // From before numbers were stored.
      lead: waiting('14', 'Agus Halim', { ...asNew('2026-11-30T02:05:00Z'), contact_phone: null }),
    },
    {
      group: 'quiet',
      last_activity_at: '2026-11-18T04:00:00Z',
      last_note: { text: 'Sedang membandingkan harga.', created_at: '2026-11-18T04:00:00Z' },
      lead: waiting('15', 'Maya Siregar', { stage: 'proposal', follow_up_on: null }),
    },
  ],
  next_cursor: null,
}
const contactCounts = {
  due: 2,
  new: 2,
  quiet: 1,
  new_over_30: 26,
  quiet_over_30: 41,
  any_leads: true,
}

const importJob = {
  id: '1',
  status: 'preview',
  filename: 'november.csv',
  total_rows: 214,
  ok_rows: 203,
  duplicate_rows: 9,
  error_rows: 2,
  errors: [
    { row: 17, field: 'source', code: 'unknown_source', message: '' },
    { row: 88, field: 'won_at', code: 'out_of_order_midnight', message: '' },
  ],
  errors_truncated: false,
  notices: {
    rows_without_external_id: 41,
    rows_without_clock_time: 37,
    ignored_columns: ['Catatan', 'Alamat proyek'],
    unknown_sources: { names: ['Brosur'], total: 1 },
    unknown_partners: { names: [], total: 0 },
  },
  created_at: '2026-12-01T03:20:00Z',
}

// As many as the API lists.
const manyProblems = {
  ...importJob,
  total_rows: 412,
  error_rows: 200,
  errors: Array.from({ length: 200 }, (_, index) => ({
    row: 2 * index + 3,
    field: index % 3 === 0 ? 'contact_phone' : 'created_at',
    code: index % 3 === 0 ? 'invalid_phone' : 'invalid_date',
    message: '',
  })),
}

// A new business: neither its sources nor its partners exist.
const nothingKnown = {
  ...importJob,
  total_rows: 3,
  ok_rows: 0,
  duplicate_rows: 0,
  error_rows: 3,
  errors: [2, 3, 4].flatMap((row) => [
    { row, field: 'source', code: 'unknown_source', message: '' },
    { row, field: 'partner', code: 'unknown_partner', message: '' },
  ]),
  notices: {
    ...importJob.notices,
    unknown_sources: { names: ['WhatsApp', 'Iklan Instagram'], total: 2 },
    unknown_partners: { names: ['Tukang Pak Darma'], total: 1 },
  },
}

const sari = { id: '1', email: 'sari@renovasirapi.id', display_name: 'Sari Wulandari' }

const me = {
  user: sari,
  role: 'owner',
  organization: {
    id: '1',
    name: 'Renovasi Rapi',
    slug: 'renovasi-rapi',
    plan: 'free',
    timezone: 'Asia/Jakarta',
    store_contact_phones: true,
  },
}

const ownerWithoutPhones = {
  ...me,
  organization: { ...me.organization, store_contact_phones: false },
}

const viewer = { ...me, role: 'viewer' }

const demoEmail = 'akuntan@renovasi.example'
const demoViewer = {
  ...viewer,
  user: { id: '3', email: demoEmail, display_name: 'Maria Simbolon' },
}

const claims = Buffer.from(JSON.stringify({ sid: '1' })).toString('base64url')

const refreshed = (who: typeof me) => ({
  access_token: `e30.${claims}.`,
  expires_in: 900,
  me: who,
})

const asViewer = { '/api/v1/auth/refresh': refreshed(viewer), '/api/v1/me': viewer }

const apiKey = {
  id: 'k1',
  name: 'Formulir situs',
  prefix: 'corong_k7f2mq9x',
  require_signature: false,
  created_at: '2026-11-05T03:11:00Z',
  last_used_at: '2026-11-30T01:52:00Z',
  revoked_at: null,
}

const createdKey = {
  api_key: { ...apiKey, id: 'k3', name: 'Aplikasi kasir', require_signature: true },
  key: 'corong_h3wz8r5t_0000contohsaja0000contohsaja0000contoh',
  signing_secret: '0000contohrahasia0000contohrahasia0000contohr',
}

const activity = (
  id: string,
  time: string,
  who: string,
  action: string,
  name: string | null,
  meta: object,
) => ({
  id,
  created_at: time,
  actor: { id: who, name: who },
  action,
  entity: action.split('.')[0],
  entity_id: id,
  entity_name: name,
  meta,
})

const shots: Shot[] = [
  {
    name: 'styleguide',
    path: '/styleguide',
    prepare: (page) => page.getByRole('button', { name: 'Tampilkan konfirmasi' }).click(),
  },
  { name: 'masuk', path: '/masuk' },
  {
    name: 'masuk-ditolak',
    path: '/masuk',
    prepare: async (page) => {
      await page.getByLabel('Email').fill('sari@renovasirapi.id')
      await page.getByLabel('Kata sandi', { exact: true }).fill('kopi tubruk sore')
      await page.getByRole('button', { name: 'Masuk' }).click()
      await page.getByRole('alert').waitFor()
    },
  },
  {
    name: 'masuk-dibatasi',
    path: '/masuk',
    prepare: async (page) => {
      await refuse(page, '/api/v1/auth/login', 429, { 'Retry-After': '18' }, {})
      await page.getByLabel('Email').fill('sari@renovasirapi.id')
      await page.getByLabel('Kata sandi', { exact: true }).fill('kopi tubruk sore')
      await page.getByRole('button', { name: 'Masuk' }).click()
      await page.getByText('Coba lagi dalam 18 detik.').waitFor()
    },
  },
  { name: 'masuk-demo', path: '/masuk', demo: true },
  {
    name: 'masuk-demo-ditolak',
    path: '/masuk',
    demo: true,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Coba demo' }).click()
      await page.getByRole('alert').waitFor()
    },
  },
  {
    name: 'masuk-menunggu',
    path: '/masuk',
    demo: true,
    pending: '/api/v1/auth/refresh',
    prepare: (page) => page.getByText('Server belum menjawab.').waitFor(),
  },
  {
    // Whoever opens the address of the demo itself while the server sleeps.
    name: 'alamat-awal-menunggu',
    path: '/',
    demo: true,
    pending: '/api/v1/auth/refresh',
    prepare: (page) => page.getByRole('button', { name: 'Coba demo' }).waitFor(),
  },
  { name: 'daftar-ditutup', path: '/daftar', demo: true },
  { name: 'daftar', path: '/daftar' },
  {
    name: 'daftar-galat',
    path: '/daftar',
    prepare: async (page) => {
      await page.getByLabel('Email').fill('sari@renovasirapi')
      await page.getByRole('button', { name: 'Buat akun' }).click()
      await page.getByText('Wajib diisi.').first().waitFor()
    },
  },
  { name: 'tidak-ada', path: '/tidak-ada' },
  { name: 'tidak-ada-di-dalam', path: '/tidak-ada', signedIn: true },
  { name: 'ringkasan', path: '/', signedIn: true, prepare: chart },
  {
    name: 'ringkasan-tabel',
    path: `/?metric=revenue_idr&source_id=${adsId}`,
    signedIn: true,
    prepare: async (page) => {
      await chart(page)
      await asTables(page)
      await page.getByRole('table', { name: 'Nilai menang per hari masuk' }).waitFor()
    },
  },
  {
    name: 'ringkasan-hitung',
    path: '/',
    signedIn: true,
    prepare: async (page) => {
      await chart(page)
      await page.getByRole('button', { name: 'Cara menghitung' }).click()
      await page.getByText('Arti tiap tahap').waitFor()
    },
  },
  {
    // Old enough to be compared.
    name: 'ringkasan-selesai',
    path: '/?from=2026-07-01&to=2026-09-30',
    signedIn: true,
    prepare: chart,
  },
  {
    name: 'ringkasan-periode',
    path: '/',
    signedIn: true,
    prepare: async (page) => {
      await chart(page)
      await openPeriod(page)
      await page.getByRole('button', { name: 'Persempit tanggal' }).click()
      await page.getByLabel('Sampai tanggal').fill('2026-09-01')
      await page.getByRole('button', { name: 'Terapkan' }).click()
      await page.getByText('Pilih antara').waitFor()
    },
  },
  {
    name: 'ringkasan-dipersempit',
    path: `/?from=2026-10-05&to=2026-10-31&source_id=${adsId}`,
    signedIn: true,
    prepare: chart,
  },
  {
    name: 'ringkasan-usaha-baru',
    path: '/',
    signedIn: true,
    begun: true,
    prepare: async (page) => {
      await chart(page)
      await page.getByRole('button', { name: 'Cara menghitung' }).click()
    },
  },
  {
    // From an address of before there were quarters.
    name: 'ringkasan-dua-kuartal',
    path: '/?from=2026-09-14&to=2026-11-02',
    signedIn: true,
    prepare: chart,
  },
  { name: 'ringkasan-memuat', path: '/', signedIn: true, pending: '/api/v1/analytics' },
  {
    name: 'ringkasan-kosong',
    path: '/',
    signedIn: true,
    answers: nothingYet,
    prepare: (page) => page.getByText('Belum ada angka untuk').waitFor(),
  },
  {
    name: 'ringkasan-gagal',
    path: '/',
    signedIn: true,
    broken: '/api/v1/analytics',
    prepare: (page) => page.getByRole('alert').nth(3).waitFor(),
  },
  {
    name: 'respons',
    path: '/respons',
    signedIn: true,
    prepare: async (page) => {
      await page.getByText('Biasanya dihubungi dalam').waitFor()
      await page.getByText('Hari paling ramai').waitFor()
    },
  },
  { name: 'respons-tabel', path: '/respons', signedIn: true, prepare: asTables },
  { name: 'respons-memuat', path: '/respons', signedIn: true, pending: '/api/v1/analytics' },
  {
    // In the first days of a quarter the one before is shown.
    name: 'respons-kosong',
    path: '/respons',
    signedIn: true,
    at: '2027-01-04T05:00:00Z',
    answers: nothingYet,
    prepare: (page) => page.getByText('Lihat yang masuk di Q1 2027').waitFor(),
  },
  {
    name: 'respons-gagal',
    path: '/respons',
    signedIn: true,
    broken: '/api/v1/analytics',
    prepare: (page) => page.getByRole('alert').nth(1).waitFor(),
  },
  { name: 'asal', path: '/asal-prospek', signedIn: true, prepare: table },
  {
    name: 'asal-terpilih',
    path: `/asal-prospek?source_id=${adsId}&sort_source=-win_rate`,
    signedIn: true,
    prepare: table,
  },
  {
    name: 'asal-usaha-baru',
    path: '/asal-prospek',
    signedIn: true,
    begun: true,
    prepare: table,
  },
  {
    name: 'asal-memuat',
    path: '/asal-prospek',
    signedIn: true,
    pending: '/api/v1/analytics',
  },
  {
    name: 'asal-kosong',
    path: '/asal-prospek',
    signedIn: true,
    answers: nothingYet,
    prepare: (page) => page.getByText('Tidak ada prospek yang masuk').waitFor(),
  },
  {
    name: 'asal-gagal',
    path: '/asal-prospek',
    signedIn: true,
    broken: '/api/v1/analytics',
    prepare: (page) => page.getByRole('alert').nth(1).waitFor(),
  },
  {
    name: 'kohort',
    path: '/kohort?from=2026-10-08&to=2026-11-30',
    signedIn: true,
    prepare: table,
  },
  {
    name: 'kohort-tabel',
    path: '/kohort?from=2026-10-08&to=2026-11-30',
    signedIn: true,
    prepare: async (page) => {
      await table(page)
      await page.getByRole('button', { name: 'Lihat sebagai tabel' }).click()
      await page.getByRole('button', { name: 'Lihat sebagai grafik' }).waitFor()
    },
  },
  { name: 'kohort-memuat', path: '/kohort', signedIn: true, pending: '/api/v1/analytics' },
  {
    name: 'kohort-kosong',
    path: '/kohort',
    signedIn: true,
    answers: nothingYet,
    prepare: (page) => page.getByText('Tidak ada prospek yang masuk').waitFor(),
  },
  {
    name: 'kohort-gagal',
    path: '/kohort',
    signedIn: true,
    broken: '/api/v1/analytics',
    prepare: (page) => page.getByRole('alert').waitFor(),
  },
  {
    name: 'menu',
    path: '/',
    signedIn: true,
    prepare: async (page) => {
      const open = page.getByRole('button', { name: 'Buka menu' })
      if (await open.isVisible()) await open.click()
    },
  },
  {
    name: 'ganti-usaha',
    path: '/pengaturan',
    signedIn: true,
    answers: {
      '/api/v1/me/organizations': {
        items: [
          { id: '1', name: 'Renovasi Rapi', role: 'owner' },
          { id: '2', name: 'Bangun Selaras Interior Nusantara', role: 'viewer' },
          { id: '3', name: 'Biliar 88', role: 'admin' },
        ],
      },
    },
    prepare: async (page) => {
      const open = page.getByRole('button', { name: 'Buka menu' })
      if (await open.isVisible()) await open.click()
      await page.getByRole('button', { name: 'Ganti usaha' }).click()
    },
  },
  {
    name: 'pengaturan',
    path: '/pengaturan',
    signedIn: true,
    prepare: async (page) => {
      await page.getByLabel('Nama usaha').fill('')
      await page.getByRole('button', { name: 'Simpan', exact: true }).click()
      await page.getByText('Wajib diisi.').waitFor()
    },
  },
  {
    name: 'pengaturan-zona-waktu',
    path: '/pengaturan',
    signedIn: true,
    prepare: async (page) => {
      await page.getByLabel('Zona waktu').selectOption('Asia/Makassar')
      await page.getByText('ikut bergeser').waitFor()
    },
  },
  {
    name: 'pengaturan-ditolak',
    path: '/pengaturan/api',
    signedIn: true,
    answers: { '/api/v1/auth/refresh': refreshed(viewer) },
    prepare: (page) => page.getByText('Hanya pemilik dan admin').waitFor(),
  },
  {
    name: 'anggota',
    path: '/pengaturan/anggota',
    signedIn: true,
    prepare: async (page) => {
      await page.getByRole('table').nth(1).waitFor()
      await page.getByRole('button', { name: 'Keluarkan Maria Simbolon' }).click()
      await page.getByRole('group', { name: 'Keluarkan Maria' }).waitFor()
    },
  },
  {
    name: 'anggota-ubah-peran',
    path: '/pengaturan/anggota',
    signedIn: true,
    answers: { '/api/v1/org/invites': { items: [] } },
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Ubah peran Bagus Hidayat' }).click()
      await page.getByText('Tidak ada undangan yang menunggu.').waitFor()
    },
  },
  {
    name: 'anggota-tidak-terkirim',
    path: '/pengaturan/anggota',
    signedIn: true,
    prepare: async (page) => {
      await page.getByRole('table').nth(1).waitFor()
      // The list is asked for at the same address.
      await page.route('**/api/v1/org/invites', (route) =>
        route.request().method() === 'POST' ? route.fulfill({ status: 503 }) : route.fallback(),
      )
      await page.getByLabel('Email').fill('putu.wirawan@renovasirapi.id')
      await page.getByLabel('Peran', { exact: true }).selectOption('viewer')
      await page.getByRole('button', { name: 'Kirim undangan' }).click()
      await page.getByRole('alert').waitFor()
    },
  },
  { name: 'anggota-memuat', path: '/pengaturan/anggota', signedIn: true, pending: '/api/v1/org/' },
  {
    name: 'anggota-gagal',
    path: '/pengaturan/anggota',
    signedIn: true,
    broken: '/api/v1/org/',
    prepare: (page) => page.getByRole('alert').nth(1).waitFor(),
  },
  { name: 'api-key', path: '/pengaturan/api', signedIn: true, prepare: table },
  {
    name: 'api-key-baru',
    path: '/pengaturan/api',
    signedIn: true,
    prepare: async (page) => {
      await table(page)
      await page.route('**/api/v1/org/api-keys', (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({ status: 201, json: createdKey })
          : route.fallback(),
      )
      await page.getByLabel('Nama', { exact: true }).fill('Aplikasi kasir')
      await page.getByLabel('Wajibkan tanda tangan').check()
      await page.getByRole('button', { name: 'Buat API key' }).click()
      await page.getByRole('button', { name: 'Sudah saya simpan' }).waitFor()
    },
  },
  {
    name: 'api-key-kosong',
    path: '/pengaturan/api',
    signedIn: true,
    answers: { '/api/v1/org/api-keys': { items: [] }, '/api/v1/sources': { items: [] } },
    prepare: async (page) => {
      await page.getByText('Contoh mengirim prospek').click()
      await page.getByText('Belum ada sumber').waitFor()
    },
  },
  { name: 'aktivitas', path: '/pengaturan/aktivitas', signedIn: true, prepare: table },
  {
    name: 'aktivitas-kosong',
    path: '/pengaturan/aktivitas',
    signedIn: true,
    answers: { '/api/v1/org/audit-log': { items: [], next_cursor: null } },
    prepare: (page) => page.getByText('Belum ada catatan.').waitFor(),
  },
  {
    name: 'aktivitas-gagal',
    path: '/pengaturan/aktivitas',
    signedIn: true,
    broken: '/api/v1/org/',
    prepare: (page) => page.getByRole('alert').waitFor(),
  },
  { name: 'undangan', path: '/undangan#contoh' },
  {
    name: 'undangan-sudah-punya-akun',
    path: '/undangan#contoh',
    prepare: async (page) => {
      await page.getByLabel('Nama Anda').fill('Putu Wirawan')
      await page.getByLabel('Kata sandi', { exact: true }).fill('kopi tubruk sore')
      await refuse(page, '/api/v1/invites/contoh/accept', 409, {}, {})
      await page.getByRole('button', { name: 'Buat akun dan bergabung' }).click()
      await page.getByText('sudah punya akun. Masukkan').waitFor()
    },
  },
  {
    name: 'undangan-sudah-masuk',
    path: '/undangan#contoh',
    signedIn: true,
    prepare: async (page) => {
      await refuse(page, '/api/v1/invites/contoh/accept', 403, {}, {})
      await page.getByRole('button', { name: 'Terima undangan' }).click()
      await page.getByRole('alert').waitFor()
    },
  },
  {
    name: 'undangan-tidak-berlaku',
    path: '/undangan#contoh',
    signedIn: true,
    prepare: async (page) => {
      await refuse(page, '/api/v1/invites/contoh/accept', 404, {}, {})
      await page.getByRole('button', { name: 'Terima undangan' }).click()
      await page.getByRole('heading', { name: 'Undangan ini tidak berlaku' }).waitFor()
    },
  },
  { name: 'prospek', path: '/prospek', signedIn: true, prepare: table },
  {
    name: 'prospek-difilter',
    path: `/prospek?stage=won&source_id=${adsId}&from=2026-10-01&to=2026-11-30&q=rizal`,
    signedIn: true,
    prepare: table,
  },
  {
    name: 'prospek-filter-terbuka',
    path: '/prospek?stage=won&from=2026-10-01&to=2026-12-31',
    signedIn: true,
    prepare: async (page) => {
      await table(page)
      await openPeriod(page)
      await page.getByRole('button', { name: 'Filter lain' }).click()
    },
  },
  {
    name: 'prospek-cari-terlalu-panjang',
    path: '/prospek',
    signedIn: true,
    prepare: async (page) => {
      await table(page)
      await page.getByRole('searchbox').fill('renovasi '.repeat(20))
      await page.getByRole('button', { name: 'Cari' }).click()
      await page.getByText('Paling banyak 120 karakter.').waitFor()
    },
  },
  {
    // As someone who tries the demo.
    name: 'prospek-demo',
    path: '/prospek',
    signedIn: true,
    demo: true,
    answers: { '/api/v1/auth/refresh': refreshed(demoViewer), '/api/v1/me': demoViewer },
    prepare: table,
  },
  { name: 'perlu-dihubungi', path: '/prospek?contact=due', signedIn: true, prepare: table },
  {
    name: 'perlu-dihubungi-banyak',
    path: '/prospek?contact=due',
    signedIn: true,
    answers: {
      '/api/v1/leads/to-contact': { ...toContact, next_cursor: 'lanjut' },
      '/api/v1/leads/to-contact/counts': {
        due: 1086,
        new: 139,
        quiet: 275,
        new_over_30: 26,
        quiet_over_30: 41,
        any_leads: true,
      },
    },
    prepare: table,
  },
  {
    name: 'perlu-dihubungi-dipindah',
    path: '/prospek?contact=due',
    signedIn: true,
    prepare: async (page) => {
      await page.route('**/api/v1/leads/13/events', (route) =>
        route.fulfill({
          status: 201,
          json: {
            lead: { ...toContact.items[2]?.lead, stage: 'contacted' },
            events: [
              ...arrival,
              { ...arrival[0], id: 2, stage_from: 'new', stage_to: 'contacted' },
            ],
            notes: [],
            has_phone: true,
            same_phone_leads: 0,
          },
        }),
      )
      await page
        .getByRole('button', { name: /^Tandai dihubungi/ })
        .first()
        .click()
      await page.getByText('Dipindahkan ke Dihubungi, dicatat pukul').waitFor()
    },
  },
  {
    name: 'perlu-dihubungi-nanti',
    path: '/prospek?contact=due',
    signedIn: true,
    prepare: async (page) => {
      await page.route('**/api/v1/leads/11/follow-up', (route) =>
        route.fulfill({
          json: {
            lead: { ...toContact.items[0]?.lead, follow_up_on: '2026-12-04' },
            events: arrival,
            notes: [],
            has_phone: true,
            same_phone_leads: 0,
          },
        }),
      )
      const later = page.getByRole('button', { name: /^Hubungi lagi nanti/ })
      await later.first().click()
      // Sooner it counts as the second half of a double click.
      await page.waitForTimeout(700)
      await page.getByRole('button', { name: '3 hari lagi' }).click()
      await page.getByText('Hubungi lagi Jum').waitFor()
      await later.first().click()
    },
  },
  {
    name: 'perlu-dihubungi-lihat',
    path: '/prospek?contact=due',
    signedIn: true,
    answers: asViewer,
    prepare: table,
  },
  {
    name: 'perlu-dihubungi-demo',
    path: '/prospek?contact=due',
    signedIn: true,
    demo: true,
    answers: { '/api/v1/auth/refresh': refreshed(demoViewer), '/api/v1/me': demoViewer },
    prepare: table,
  },
  {
    name: 'perlu-dihubungi-kosong',
    path: '/prospek?contact=due',
    signedIn: true,
    answers: {
      '/api/v1/leads/to-contact': noLeads,
      '/api/v1/leads/to-contact/counts': { ...contactCounts, due: 0, new: 0, quiet: 0 },
    },
    prepare: (page) => page.getByText('Tidak ada yang perlu dihubungi hari ini.').last().waitFor(),
  },
  {
    name: 'perlu-dihubungi-memuat',
    path: '/prospek?contact=due',
    signedIn: true,
    pending: '/api/v1/leads/to-contact',
  },
  {
    name: 'perlu-dihubungi-gagal',
    path: '/prospek?contact=due',
    signedIn: true,
    broken: '/api/v1/leads/to-contact',
    prepare: failed,
  },
  {
    name: 'prospek-lama-didiamkan',
    path: '/prospek?contact=quiet_over_30',
    signedIn: true,
    prepare: table,
  },
  {
    name: 'prospek-terunduh',
    path: '/prospek?stage=won',
    signedIn: true,
    prepare: async (page) => {
      await table(page)
      await page.route('**/api/v1/leads/export.csv*', (route) =>
        route.fulfill({ contentType: 'text/csv', body: 'contact_name\r\n' }),
      )
      await page.getByRole('button', { name: 'Unduh CSV' }).click()
      await page.getByText('sudah diunduh').waitFor()
    },
  },
  {
    name: 'prospek-terlalu-banyak',
    path: '/prospek',
    signedIn: true,
    prepare: async (page) => {
      await table(page)
      const errors = [{ field: 'rows', code: 'too_many_rows', message: '' }]
      await refuse(page, '/api/v1/leads/export.csv', 422, {}, { errors })
      await page.getByRole('button', { name: 'Unduh CSV' }).click()
      await page.getByText('terlalu banyak untuk satu berkas').waitFor()
    },
  },
  {
    name: 'prospek-kosong',
    path: '/prospek',
    signedIn: true,
    answers: { '/api/v1/leads': noLeads, '/api/v1/leads?limit=1': noLeads },
    prepare: (page) => page.getByText('Impor berkas CSV, atau').waitFor(),
  },
  { name: 'prospek-memuat', path: '/prospek', signedIn: true, pending: '/api/v1/leads' },
  {
    name: 'prospek-gagal',
    path: '/prospek',
    signedIn: true,
    broken: '/api/v1/leads',
    prepare: failed,
  },
  {
    name: 'prospek-detail-gagal',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    broken: '/api/v1/leads',
    prepare: failed,
  },
  {
    // From a report about a period that is over, so the list does not show it.
    name: 'prospek-tersimpan',
    path: '/prospek?from=2026-10-01&to=2026-10-31',
    signedIn: true,
    answers: {
      [`/api/v1/leads/${lead.id}`]: {
        lead,
        events: arrival,
        notes: [],
        has_phone: true,
        same_phone_leads: 0,
      },
    },
    prepare: async (page) => {
      await page.getByRole('link', { name: 'Tambah prospek' }).click()
      await page.getByLabel('Nama kontak').fill('Rizal Hutagalung')
      await page.getByLabel('Sumber', { exact: true }).selectOption('Iklan Instagram')
      await page.route('**/api/v1/leads', (route) =>
        route.fulfill({
          status: 201,
          json: { lead, events: arrival, notes: [], has_phone: true, same_phone_leads: 0 },
        }),
      )
      await page.getByRole('button', { name: 'Simpan prospek' }).click()
      await page.getByText('Prospek tersimpan').waitFor()
    },
  },
  {
    name: 'prospek-tanpa-hasil',
    path: '/prospek?stage=won&from=2026-11-30&to=2026-11-01',
    signedIn: true,
    answers: { '/api/v1/leads': noLeads },
    prepare: (page) => page.getByText('Kurangi filternya').waitFor(),
  },
  {
    name: 'prospek-baru',
    path: '/prospek/baru',
    signedIn: true,
    prepare: async (page) => {
      await page.getByLabel('Perkiraan nilai').fill('1,5 juta')
      await page.getByRole('button', { name: 'Simpan prospek' }).click()
      await page.getByText('Pilih salah satu.').waitFor()
    },
  },
  {
    name: 'prospek-baru-tanpa-sumber',
    path: '/prospek/baru',
    signedIn: true,
    answers: { '/api/v1/sources': { items: [] } },
    prepare: (page) => page.getByText('Prospek Anda datang dari mana?').waitFor(),
  },
  {
    name: 'prospek-detail',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    prepare: async (page) => {
      await openForm(page)
      await page.getByLabel('Tahap berikutnya').selectOption('won')
      await page.getByRole('button', { name: 'Pindahkan', exact: true }).click()
      await page.getByRole('group', { name: 'Pindahkan dari' }).waitFor()
    },
  },
  {
    name: 'prospek-tidak-jadi',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    answers: {
      [`/api/v1/leads/${lead.id}`]: {
        lead: { ...lead, stage: 'new', first_contacted_at: null },
        events: arrival,
        notes: [],
        has_phone: true,
        same_phone_leads: 0,
      },
    },
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Tidak jadi', exact: true }).click()
      await page.getByRole('radio', { name: 'Lainnya' }).check()
      await page.getByRole('button', { name: 'Pindahkan', exact: true }).click()
      await page.getByText('Pilih salah satu.').first().waitFor()
    },
  },
  {
    // The browser gives half a time the same value as an empty field.
    name: 'prospek-waktu-setengah',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    prepare: async (page) => {
      await openForm(page)
      await page.getByLabel('Tahap berikutnya').selectOption('won')
      await page.getByLabel('Kapan terjadi').focus()
      await page.keyboard.type('1111')
      await page.keyboard.press('Enter')
      await page.getByText('Tanggal dan jamnya belum lengkap.').waitFor()
    },
  },
  {
    name: 'prospek-ubah',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Ubah data' }).click()
      await page.getByLabel('Masuk kapan').waitFor()
    },
  },
  {
    name: 'prospek-batalkan',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Batalkan perpindahan terakhir' }).click()
      await page.getByRole('group', { name: 'Batalkan perpindahan dari' }).waitFor()
    },
  },
  {
    name: 'prospek-riwayat',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Pilih tanggal' }).click()
      await page.getByLabel('Tanggal follow-up').fill('')
      await page.getByRole('button', { name: 'Simpan', exact: true }).click()
      await page
        .getByRole('button', { name: /^Hapus catatan/ })
        .first()
        .click()
      await page.getByRole('group', { name: 'Hapus catatan ini?' }).waitFor()
    },
  },
  {
    name: 'prospek-sudah-tidak-jadi',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    answers: {
      [`/api/v1/leads/${lead.id}`]: {
        lead: { ...lead, stage: 'lost', closed_at: '2026-11-12T03:00:00Z' },
        events: [
          ...arrival,
          {
            ...arrival[0],
            id: 2,
            stage_from: 'contacted',
            stage_to: 'lost',
            occurred_at: '2026-11-12T03:00:00Z',
            lost_reason: 'other',
            lost_reason_text: 'renovasinya ditunda sampai tahun depan',
          },
        ],
        notes: [],
        has_phone: true,
        same_phone_leads: 0,
      },
    },
  },
  {
    // Why there is no button for a chat, with the way to the setting.
    name: 'prospek-tanpa-nomor',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    answers: {
      '/api/v1/auth/refresh': refreshed(ownerWithoutPhones),
      '/api/v1/me': ownerWithoutPhones,
      [`/api/v1/leads/${lead.id}`]: {
        lead: { ...lead, contact_phone: null },
        events: arrival,
        notes: [],
        has_phone: true,
        same_phone_leads: 0,
      },
    },
    prepare: (page) => page.getByText('Buka pengaturannya').waitFor(),
  },
  {
    name: 'prospek-detail-demo',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    demo: true,
    answers: {
      '/api/v1/auth/refresh': refreshed(demoViewer),
      '/api/v1/me': demoViewer,
      // As the API gives it to viewers.
      [`/api/v1/leads/${lead.id}`]: {
        lead: { ...lead, contact_phone: '+62 8•• ••• 7890' },
        events: arrival,
        notes: [],
        has_phone: true,
        same_phone_leads: 0,
      },
    },
    prepare: (page) => page.getByText('Di akun demo tombolnya dimatikan').waitFor(),
  },
  { name: 'sumber', path: '/pengaturan/sumber', signedIn: true, prepare: table },
  { name: 'sumber-memuat', path: '/pengaturan/sumber', signedIn: true, pending: '/api/v1/sources' },
  {
    name: 'sumber-gagal',
    path: '/pengaturan/sumber',
    signedIn: true,
    broken: '/api/v1/sources',
    prepare: failed,
  },
  {
    name: 'sumber-kosong',
    path: '/pengaturan/sumber',
    signedIn: true,
    answers: { '/api/v1/sources': { items: [] }, '/api/v1/partners': { items: [] } },
  },
  {
    name: 'impor',
    path: '/prospek/impor',
    signedIn: true,
    prepare: async (page) => {
      await page
        .getByLabel('Berkas CSV')
        .setInputFiles({ name: 'november.csv', mimeType: 'text/csv', buffer: Buffer.from('x') })
      await page.getByRole('button', { name: 'Periksa berkas' }).click()
      await page.getByText('Belum ada yang disimpan.').waitFor()
    },
  },
  {
    name: 'impor-belum-ada',
    path: '/prospek/impor',
    signedIn: true,
    answers: { '/api/v1/imports': nothingKnown },
    prepare: async (page) => {
      await page
        .getByLabel('Berkas CSV')
        .setInputFiles({ name: 'november.csv', mimeType: 'text/csv', buffer: Buffer.from('x') })
      await page.getByRole('button', { name: 'Periksa berkas' }).click()
      await page.getByText('Belum ada yang disimpan.').waitFor()
    },
  },
  {
    name: 'impor-berulang',
    path: '/prospek/impor',
    signedIn: true,
    prepare: async (page) => {
      await refuse(
        page,
        '/api/v1/imports',
        409,
        {},
        { imported_file: { import_id: lead.id, leads_left: 203 } },
      )
      await page
        .getByLabel('Berkas CSV')
        .setInputFiles({ name: 'november.csv', mimeType: 'text/csv', buffer: Buffer.from('x') })
      await page.getByRole('button', { name: 'Periksa berkas' }).click()
      await page.getByRole('alert').waitFor()
    },
  },
  {
    name: 'impor-terlalu-lama',
    path: '/prospek/impor',
    signedIn: true,
    prepare: async (page) => {
      const errors = [{ field: 'file', code: 'took_too_long', message: '' }]
      await refuse(page, '/api/v1/imports', 422, {}, { errors })
      await page
        .getByLabel('Berkas CSV')
        .setInputFiles({ name: 'november.csv', mimeType: 'text/csv', buffer: Buffer.from('x') })
      await page.getByRole('button', { name: 'Periksa berkas' }).click()
      await page.locator('[aria-invalid=true]').waitFor()
    },
  },
  {
    name: 'impor-terlalu-besar',
    path: '/prospek/impor',
    signedIn: true,
    prepare: async (page) => {
      const buffer = Buffer.alloc(4 * 1024 * 1024 + 1)
      await page
        .getByLabel('Berkas CSV')
        .setInputFiles({ name: 'setahun.csv', mimeType: 'text/csv', buffer })
      await page.getByRole('button', { name: 'Periksa berkas' }).click()
      await page.locator('[aria-invalid=true]').waitFor()
    },
  },
  { name: 'impor-selesai', path: '/prospek/impor/1', signedIn: true, prepare: table },
  {
    name: 'impor-hapus',
    path: '/prospek/impor/1',
    signedIn: true,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Hapus semua prospek dari impor ini' }).click()
      await page.getByRole('group', { name: /^Hapus 203/ }).waitFor()
    },
  },
  {
    name: 'impor-banyak-masalah',
    path: '/prospek/impor',
    signedIn: true,
    answers: { '/api/v1/imports': manyProblems },
    prepare: async (page) => {
      await page
        .getByLabel('Berkas CSV')
        .setInputFiles({ name: 'november.csv', mimeType: 'text/csv', buffer: Buffer.from('x') })
      await page.getByRole('button', { name: 'Periksa berkas' }).click()
      await page.getByText('Belum ada yang disimpan.').waitFor()
    },
  },
  { name: 'impor-ditolak', path: '/prospek/impor', signedIn: true, answers: asViewer },
  { name: 'impor-memuat', path: '/prospek/impor/1', signedIn: true, pending: '/api/v1/imports' },
  {
    name: 'impor-gagal',
    path: '/prospek/impor/1',
    signedIn: true,
    broken: '/api/v1/imports',
    prepare: failed,
  },
  { name: 'panjang-ringkasan', path: '/', signedIn: true, stretched: true, prepare: chart },
  { name: 'panjang-respons', path: '/respons', signedIn: true, stretched: true },
  { name: 'panjang-asal', path: '/asal-prospek', signedIn: true, stretched: true },
  { name: 'panjang-kohort', path: '/kohort', signedIn: true, stretched: true },
  {
    name: 'panjang-prospek',
    path: `/prospek?source_id=${adsId}&from=2026-10-01`,
    signedIn: true,
    stretched: true,
    prepare: table,
  },
  {
    name: 'panjang-detail',
    path: `/prospek/${lead.id}`,
    signedIn: true,
    stretched: true,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Hapus prospek' }).click()
    },
  },
  {
    name: 'panjang-sumber',
    path: '/pengaturan/sumber',
    signedIn: true,
    stretched: true,
    prepare: table,
  },
  {
    name: 'panjang-impor',
    path: '/prospek/impor/1',
    signedIn: true,
    stretched: true,
    prepare: table,
  },
  {
    name: 'panjang-anggota',
    path: '/pengaturan/anggota',
    signedIn: true,
    stretched: true,
    prepare: table,
  },
  {
    name: 'panjang-aktivitas',
    path: '/pengaturan/aktivitas',
    signedIn: true,
    stretched: true,
    prepare: table,
  },
  {
    name: 'gagal-dimuat',
    path: '/',
    broken: '/api/v1/auth/refresh',
  },
]
const allWidths = [375, 768, 1440]
// npm run shots -- prospek 375 only takes the pages that start with that, that wide.
const asked = process.argv.slice(2)
const names = asked.filter((one) => !allWidths.includes(Number(one)))
const widths =
  asked.length === names.length ? allWidths : allWidths.filter((one) => asked.includes(String(one)))

const answers: Record<string, unknown> = {
  '/api/v1/analytics/overview': {
    ...reportOf,
    current: { ...november, ...overview },
    previous: {
      ...october,
      ...overview,
      leads: 312,
      contacted_rate: 251 / 312,
      qualified_rate: 149 / 312,
      win_rate: 71 / 312,
      closed_win_rate: 71 / 219,
      revenue_idr: 171_938_000,
      median_seconds_to_contact: 38 * 60,
    },
  },
  '/api/v1/analytics/funnel': {
    ...reportOf,
    current: funnel(november, [347, 268, 151, 102, 64], [12, 71, 23, 19]),
    previous: funnel(october, [312, 251, 149, 108, 71], [9, 80, 31, 28]),
  },
  '/api/v1/analytics/response-time': {
    ...reportOf,
    current: responseTime(
      november,
      [31, 42, 71, 63, 44, 17],
      [12, 14, 19, 12, 6, 1],
      79,
      2820,
      68_400,
    ),
    previous: responseTime(
      october,
      [38, 47, 66, 52, 35, 13],
      [15, 17, 20, 12, 6, 1],
      61,
      2280,
      57_600,
    ),
  },
  '/api/v1/analytics/timeseries': {
    ...reportOf,
    current: {
      ...november,
      buckets: days(
        november.from,
        [
          14, 14, 12, 8, 12, 19, 16, 9, 11, 7, 10, 13, 17, 15, 6, 9, 12, 11, 8, 12, 17, 13, 7, 10,
          9, 11, 14, 14, 12, 5,
        ],
      ),
    },
    previous: {
      ...october,
      buckets: days(
        october.from,
        [
          9, 12, 12, 11, 10, 14, 16, 8, 7, 9, 12, 10, 13, 15, 11, 6, 8, 9, 13, 10, 13, 12, 9, 7, 8,
          10, 11, 9, 8, 10,
        ],
      ),
    },
  },
  '/api/v1/analytics/heatmap': {
    ...reportOf,
    current: heatmap(november, [2.5, 1.8, 1.6, 1.7, 1.5, 1.4, 2.1]),
    previous: heatmap(october, [1.6, 1.5, 1.4, 1.9, 1.9, 1.3, 1.2]),
  },
  '/api/v1/analytics/cohorts': {
    ...reportOf,
    // From early October, so that every column has weeks that are old enough.
    current: cohorts({ from: '2026-10-08', to: '2026-11-30' }, [
      ['2026-10-08', '2026-10-11', 41, [3, 6, 9], 3],
      ['2026-10-12', '2026-10-18', 83, [5, 11, 19], 3],
      ['2026-10-19', '2026-10-25', 76, [6, 12, 15], 3],
      ['2026-10-26', '2026-11-01', 0, [], 0],
      ['2026-11-02', '2026-11-08', 91, [4, 13, 14], 2],
      ['2026-11-09', '2026-11-15', 87, [7, 9, 9], 2],
      ['2026-11-16', '2026-11-22', 79, [2, 2, 2], 1],
      ['2026-11-23', '2026-11-29', 84, [0, 0, 0], 0],
      ['2026-11-30', '2026-11-30', 5, [0, 0, 0], 0],
    ]),
    previous: cohorts({ from: '2026-08-15', to: '2026-10-07' }, [
      ['2026-08-15', '2026-10-07', 402, [31, 58, 77], 3],
    ]),
  },
  '/api/v1/analytics/breakdown?by=source': breakdownReport(breakdown.source),
  '/api/v1/analytics/breakdown?by=partner': breakdownReport(breakdown.partner),
  '/api/v1/analytics/lost-reasons': {
    ...november,
    lost: 125,
    reasons: [
      { reason: 'no_reply', leads: 41 },
      { reason: 'price', leads: 29 },
      { reason: 'elsewhere', leads: 17 },
      { reason: 'only_asking', leads: 14 },
      { reason: 'none', leads: 13 },
      { reason: 'not_served', leads: 8 },
      { reason: 'other', leads: 3 },
    ],
  },
  '/api/v1/leads/to-contact': toContact,
  '/api/v1/leads/to-contact/counts': contactCounts,
  '/api/v1/leads?limit=1': {
    items: [{ ...lead, created_at: '2025-06-26T03:00:00Z' }],
    next_cursor: 'lanjut',
  },
  '/api/v1/leads': {
    items: [
      lead,
      {
        ...lead,
        id: '2',
        contact_name: 'Ayu Anggraini Kusumawardhani',
        source: { id: 'a3', name: 'Rekomendasi pelanggan' },
        partner: undefined,
        value_idr: null,
        stage: 'new',
        created_at: '2026-11-03T09:17:00Z',
        first_contacted_at: null,
        stage_since: '2026-11-03T09:17:00Z',
      },
      {
        ...lead,
        id: '3',
        contact_name: 'Nyoman Wijaya',
        source: { id: 'a4', name: 'WhatsApp' },
        partner: { id: 'b2', name: 'Bangun Selaras' },
        value_idr: 186_400_000,
        stage: 'won',
        created_at: '2026-10-28T02:05:00Z',
        first_contacted_at: '2026-10-31T07:40:00Z',
        closed_at: '2026-11-19T04:12:00Z',
        stage_since: '2026-11-19T04:12:00Z',
      },
      {
        ...lead,
        id: '4',
        contact_name: 'Fitri Siregar',
        // From before numbers were stored.
        contact_phone: null,
        value_idr: 4_350_000,
        stage: 'lost',
        created_at: '2026-10-27T14:31:00Z',
        first_contacted_at: null,
        closed_at: '2026-11-02T08:00:00Z',
        stage_since: '2026-11-02T08:00:00Z',
      },
    ],
    next_cursor: 'lanjut',
  },
  [`/api/v1/leads/${lead.id}`]: {
    lead,
    events: [
      ...arrival,
      {
        id: 2,
        stage_from: 'new',
        stage_to: 'contacted',
        occurred_at: '2026-11-03T13:29:00Z',
        actor_kind: 'user',
        actor_name: 'Bagus Hidayat',
        value_idr: 11_830_000,
      },
    ],
    notes: [
      {
        id: 'n1',
        text: 'Rumahnya di gang, truk tidak bisa masuk.\nMinta dihitung ulang tanpa plafon.',
        author_name: 'Bagus Hidayat',
        created_at: '2026-11-09T02:17:00Z',
      },
      {
        id: 'n2',
        text: 'Mau dibicarakan dulu di rumah.',
        author_name: 'Sari Wulandari',
        created_at: '2026-11-24T09:40:00Z',
      },
    ],
    has_phone: true,
    same_phone_leads: 2,
  },
  '/api/v1/sources': {
    items: [
      { id: 'a1', name: 'Formulir situs', kind: 'website' },
      { id: adsId, name: 'Iklan Instagram', kind: 'ads' },
      { id: 'a3', name: 'Rekomendasi pelanggan', kind: 'referral' },
      { id: 'a4', name: 'WhatsApp', kind: 'whatsapp' },
    ],
  },
  '/api/v1/partners': {
    items: [
      { id: 'b2', name: 'Bangun Selaras', active: false },
      { id: 'b1', name: 'Tukang Pak Darma', active: true },
    ],
  },
  '/api/v1/imports': importJob,
  '/api/v1/imports/1': {
    ...importJob,
    status: 'completed',
    notices: undefined,
    leads_left: 203,
    leads_worked_on: 12,
  },
  '/api/v1/auth/refresh': refreshed(me),
  '/api/v1/me': me,
  '/api/v1/me/organizations': { items: [{ id: '1', name: 'Renovasi Rapi', role: 'owner' }] },
  '/api/v1/org/invites': {
    items: [
      {
        id: 'i1',
        email: 'putu.wirawan@renovasirapi.id',
        role: 'viewer',
        expires_at: '2026-12-06T02:20:00Z',
        invited_by: { id: 'u1', name: 'Sari Wulandari' },
      },
      {
        id: 'i2',
        email: 'lestari.handayani.pratiwi@bangunselarasinterior.id',
        role: 'admin',
        expires_at: '2026-11-24T09:05:00Z',
        invited_by: { id: 'u2', name: 'Bagus Hidayat' },
      },
    ],
  },
  '/api/v1/org/api-keys': {
    items: [
      apiKey,
      {
        ...apiKey,
        id: 'k2',
        name: 'Uji coba',
        prefix: 'corong_p4dn6v2c',
        require_signature: true,
        last_used_at: null,
        revoked_at: '2026-11-06T07:30:00Z',
      },
    ],
  },
  '/api/v1/org/audit-log': {
    items: [
      activity(
        '1',
        '2026-11-30T02:20:00Z',
        'Sari Wulandari',
        'invite.created',
        'putu.wirawan@renovasirapi.id',
        { role: 'viewer' },
      ),
      activity('8', '2026-11-29T03:47:00Z', 'Bagus Hidayat', 'lead.updated', 'Nyoman Wijaya', {
        fields: ['contact_name', 'value_idr'],
        value_idr: { from: 210_000_000, to: 186_400_000 },
      }),
      activity(
        '9',
        '2026-11-29T03:41:00Z',
        'Bagus Hidayat',
        'lead.move_undone',
        'Rizal Hutagalung',
        { from: 'won', to: 'contacted', occurred_at: '2026-11-28T02:10:00Z' },
      ),
      activity('2', '2026-11-28T08:14:00Z', 'Bagus Hidayat', 'lead.deleted', null, {}),
      activity('7', '2026-11-27T09:02:00Z', 'Maria Simbolon', 'leads.exported', 'Renovasi Rapi', {
        rows: 1284,
        stage: 'won',
      }),
      activity(
        '3',
        '2026-11-27T04:36:00Z',
        'Sari Wulandari',
        'member.role_changed',
        'Bagus Hidayat',
        { from: 'viewer', to: 'admin' },
      ),
      activity(
        '4',
        '2026-11-17T08:41:00Z',
        'Bagus Hidayat',
        'invite.accepted',
        'bagus.hidayat@renovasirapi.id',
        { role: 'viewer' },
      ),
      activity('5', '2026-11-06T07:30:00Z', 'Sari Wulandari', 'api_key.revoked', 'Uji coba', {}),
      activity('6', '2026-11-04T10:02:00Z', 'Sari Wulandari', 'organization.updated', null, {
        name: 'Renovasi Rapi',
        timezone: 'Asia/Jakarta',
        store_contact_phones: true,
      }),
    ],
    next_cursor: 'lanjut',
  },
  '/api/v1/org/members': {
    items: [
      { user: sari, role: 'owner', joined_at: '2026-11-03T02:14:00Z' },
      {
        user: { id: '2', email: 'bagus.hidayat@renovasirapi.id', display_name: 'Bagus Hidayat' },
        role: 'admin',
        joined_at: '2026-11-17T08:41:00Z',
      },
      {
        user: { id: '3', email: 'maria.simbolon@hitungbuku.id', display_name: 'Maria Simbolon' },
        role: 'viewer',
        joined_at: '2026-12-08T04:05:00Z',
      },
    ],
  },
}

const counts = ['leads', 'contacted', 'won', 'lost', 'reached', 'lost_here', 'open_here', 'count']
const amounts = ['revenue_idr', 'value_idr', 'not_contacted', 'value']
const names100 = ['name', 'contact_name', 'display_name', 'actor_name', 'filename']

// Some names have words to break between, those of people do not.
const longName = (name: string, key: string) =>
  (key === 'contact_name' || key === 'display_name'
    ? name.replaceAll(' ', '') + 'kusumawardhani'.repeat(8)
    : `${name} dan Renovasi Rumah Tinggal, Ruko, Perkantoran, serta Perabot Kayu Jati se-Jawa Timur Raya`
  ).slice(0, 100)

const stretch = (answer: unknown): unknown =>
  JSON.parse(JSON.stringify(answer), (key: string, value: unknown) => {
    if (typeof value === 'number' && [...counts, ...amounts].includes(key)) return value * 1000
    if (typeof value === 'string' && names100.includes(key)) return longName(value, key)
    return value
  })

const began = '2026-09-10T03:00:00Z'

interface Trend {
  current: { buckets: { value: number }[] }
  previous: { buckets: { value: number }[] }
}

// The value of the won leads instead of how many came in, with the sums above the chart.
function inRupiah({ current, previous, ...report }: Trend) {
  const spread = (part: Trend['current'], total: number) => {
    const leads = part.buckets.reduce((sum, { value }) => sum + value, 0)
    let before = 0
    const upTo = (count: number) => (leads === 0 ? 0 : Math.round((count * total) / leads))
    const buckets = part.buckets.map((bucket) => {
      const value = upTo(before + bucket.value) - upTo(before)
      before += bucket.value
      return { ...bucket, value }
    })
    return { ...part, buckets }
  }
  return {
    ...report,
    current: spread(current, overview.revenue_idr),
    previous: spread(previous, 171_938_000),
  }
}

async function playApi(
  page: Page,
  { signedIn = false, stretched = false, begun = false, broken, pending, answers: own }: Shot,
) {
  await page.route('**/api/v1/**', (route) => {
    const { pathname, searchParams } = new URL(route.request().url())
    // The answers that depend on more than the path.
    const kind = ['by', 'limit'].find((name) => searchParams.has(name))
    const operation =
      kind === undefined ? pathname : `${pathname}?${kind}=${searchParams.get(kind) ?? ''}`
    if (pending !== undefined && pathname.startsWith(pending)) return undefined
    if (broken !== undefined && pathname.startsWith(broken)) {
      return route.fulfill({ status: 500, body: '' })
    }
    let answer = own?.[operation] ?? answers[operation]
    if (answer !== undefined && searchParams.get('metric') === 'revenue_idr')
      answer = inRupiah(answer as Trend)
    if (begun && operation === '/api/v1/leads?limit=1') {
      answer = { items: [{ ...lead, created_at: began }], next_cursor: null }
    }
    if (answer !== undefined && pathname.startsWith('/api/v1/analytics/')) {
      // The weeks of the cohorts are written out for the period of their pictures.
      if (!pathname.endsWith('/cohorts') && !pathname.endsWith('/lost-reasons')) {
        answer = forPeriod(answer as Parameters<typeof forPeriod>[0], searchParams)
      }
      if (begun) answer = { ...(answer as object), first_lead_at: began }
    }
    return signedIn && answer !== undefined
      ? route.fulfill({ json: stretched ? stretch(answer) : answer })
      : route.fulfill({
          status: 401,
          contentType: 'application/problem+json',
          body: JSON.stringify({ type: 'about:blank', title: 'Unauthorized', status: 401 }),
        })
  })
}

async function serve() {
  const server = await createServer({ server: { port: 0 }, logLevel: 'warn' })
  await server.listen()
  const origin = server.resolvedUrls?.local[0]
  if (origin === undefined) throw new Error('Vite did not report a local URL')
  return { server, origin }
}

const demoSettings = {
  VITE_REGISTRATION: 'closed',
  VITE_DEMO_EMAIL: demoEmail,
  VITE_DEMO_PASSWORD: 'lihat lihat saja dulu',
  VITE_EXPORT_MAX_ROWS: '5000',
}

const browser = await chromium.launch()
const problems: string[] = []

async function take(shot: Shot, width: number, origin: string) {
  const name = `${shot.name}-${String(width)}`
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    // Otherwise a color may still be on its way.
    reducedMotion: 'reduce',
  })
  page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`))
  await page.clock.setFixedTime(shot.at ?? now)
  await playApi(page, shot)

  await page.goto(new URL(shot.path, origin).href)
  await page.getByRole('heading', { level: 1 }).waitFor()
  await shot.prepare?.(page)
  const { contentWidth, fontLoaded, cutOff } = await page.evaluate<{
    contentWidth: number
    fontLoaded: boolean
    cutOff: number
  }>(`document.fonts.ready.then((fonts) => ({
    contentWidth: document.documentElement.scrollWidth,
    cutOff: Math.max(0, ...[...document.querySelectorAll('table')].map(({ parentElement: box }) => box.scrollWidth - box.clientWidth)),
    fontLoaded: [...fonts].some((font) => font.family.includes('Plus Jakarta Sans') && font.status === 'loaded'),
  }))`)
  if (contentWidth > width) problems.push(`${name}: content is ${String(contentWidth)}px wide`)
  // Nothing shows that there is more to the right, such as half of a button. Phones have cards, or
  // a table that is meant to be moved. Very long names may need more room than there is.
  const fits = width >= 768 && shot.stretched !== true && shot.path !== '/styleguide'
  if (fits && cutOff > 0) problems.push(`${name}: a table is ${String(cutOff)}px too wide`)
  if (!fontLoaded) problems.push(`${name}: the font did not load`)

  await page.screenshot({ path: `.shots/${name}.png`, fullPage: true })
  console.log(`.shots/${name}.png`)
  await page.close()
}

async function takeAll(queue: Shot[]) {
  if (queue.length === 0) return
  const { server, origin } = await serve()
  const work = async () => {
    for (let shot = queue.shift(); shot !== undefined; shot = queue.shift()) {
      const current = shot
      await Promise.all(widths.map((width) => take(current, width, origin)))
    }
  }
  try {
    await Promise.all([work(), work(), work()])
  } finally {
    await server.close()
  }
}

try {
  const wanted = shots.filter(
    ({ name }) => names.length === 0 || names.some((start) => name.startsWith(start)),
  )
  await takeAll(wanted.filter(({ demo = false }) => !demo))
  // Vite reads these when it starts, so the demo needs a server of its own.
  Object.assign(process.env, demoSettings)
  await takeAll(wanted.filter(({ demo = false }) => demo))
} finally {
  await browser.close()
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exitCode = 1
}
