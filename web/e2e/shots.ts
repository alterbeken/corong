// Saves full-page screenshots to web/.shots and fails if a page is wider than
// the screen, throws, or falls back to a system font. The API is played by this
// script, so no database is needed.
import { chromium, type Page } from '@playwright/test'
import { createServer } from 'vite'

interface Shot {
  name: string
  path: string
  signedIn?: boolean
  // An API path that answers 500.
  broken?: string
  // Brings the page into the state to show.
  prepare?: (page: Page) => Promise<void>
}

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
  { name: 'ringkasan', path: '/', signedIn: true },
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
    name: 'anggota',
    path: '/anggota',
    signedIn: true,
    prepare: (page) => page.getByRole('table').waitFor(),
  },
  {
    name: 'anggota-gagal',
    path: '/anggota',
    signedIn: true,
    broken: '/api/v1/org/members',
    prepare: (page) => page.getByRole('alert').waitFor(),
  },
  {
    name: 'gagal-dimuat',
    path: '/',
    broken: '/api/v1/auth/refresh',
  },
]
const widths = [375, 768, 1440]

const sari = { id: '1', email: 'sari@renovasirapi.id', display_name: 'Sari Wulandari' }
const claims = Buffer.from(JSON.stringify({ sid: '1' })).toString('base64url')

const answers: Record<string, unknown> = {
  '/api/v1/auth/refresh': { access_token: `e30.${claims}.`, expires_in: 900 },
  '/api/v1/me': {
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

async function playApi(page: Page, { signedIn = false, broken }: Shot) {
  await page.route('**/api/v1/**', (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === broken) return route.fulfill({ status: 500, body: '' })
    const answer = answers[pathname]
    return signedIn && answer !== undefined
      ? route.fulfill({ json: answer })
      : route.fulfill({
          status: 401,
          contentType: 'application/problem+json',
          body: JSON.stringify({ type: 'about:blank', title: 'Unauthorized', status: 401 }),
        })
  })
}

const server = await createServer({ server: { port: 0 }, logLevel: 'warn' })
await server.listen()
const origin = server.resolvedUrls?.local[0]
if (origin === undefined) throw new Error('Vite did not report a local URL')

const browser = await chromium.launch()
const problems: string[] = []

async function take(shot: Shot, width: number) {
  const name = `${shot.name}-${String(width)}`
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`))
  await playApi(page, shot)

  await page.goto(new URL(shot.path, origin).href)
  await page.getByRole('heading', { level: 1 }).waitFor()
  await shot.prepare?.(page)
  const { contentWidth, fontLoaded } = await page.evaluate<{
    contentWidth: number
    fontLoaded: boolean
  }>(`document.fonts.ready.then((fonts) => ({
    contentWidth: document.documentElement.scrollWidth,
    fontLoaded: [...fonts].some((font) => font.family.includes('Archivo') && font.status === 'loaded'),
  }))`)
  if (contentWidth > width) problems.push(`${name}: content is ${String(contentWidth)}px wide`)
  if (!fontLoaded) problems.push(`${name}: Archivo did not load`)

  await page.screenshot({ path: `.shots/${name}.png`, fullPage: true })
  console.log(`.shots/${name}.png`)
  await page.close()
}

try {
  for (const shot of shots) {
    await Promise.all(widths.map((width) => take(shot, width)))
  }
} finally {
  await browser.close()
  await server.close()
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exitCode = 1
}
