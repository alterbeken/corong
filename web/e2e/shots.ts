// Saves full-page screenshots to web/.shots and fails if a page is wider than
// the screen, throws, or falls back to a system font. The API is played by this
// script, so no database is needed.
import { chromium, type Page } from '@playwright/test'
import { createServer } from 'vite'

interface Shot {
  name: string
  path: string
  // Brings the page into the state to show.
  prepare?: (page: Page) => Promise<void>
}

const shots: Shot[] = [
  { name: 'styleguide', path: '/styleguide' },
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
]
const widths = [375, 768, 1440]

async function playApi(page: Page) {
  await page.route('**/api/v1/**', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/problem+json',
      body: JSON.stringify({ type: 'about:blank', title: 'Unauthorized', status: 401 }),
    }),
  )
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
  await playApi(page)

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
