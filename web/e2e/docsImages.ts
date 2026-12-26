// Takes the pictures of the README from a running Corong with the demo data. The
// numbers in it are from: go run ./cmd/seed -seed=1 -until=2026-12-26
//   npm run docs-images -- http://localhost:5173 'kopi tubruk pagi'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const [origin = 'http://localhost:5173', password = 'kopi tubruk pagi'] = process.argv.slice(2)
// They end more than 30 days before the data does, so most leads have an outcome and every
// change is judged. The half year before is in the data too.
const quarter = 'from=2026-08-28&to=2026-11-25'
const halfYear = 'from=2026-05-30&to=2026-11-25'

// Without a heading it is the whole window, otherwise only the part below it.
const pictures = [
  { name: 'overview', path: `/?${quarter}` },
  { name: 'funnel', path: `/corong?${halfYear}`, heading: 'Prospek tertahan di mana' },
  { name: 'sources', path: `/perbandingan?${halfYear}`, heading: 'Sumber' },
  { name: 'partners', path: `/perbandingan?${halfYear}`, heading: 'Mitra' },
  {
    name: 'speed',
    path: `/kecepatan?${halfYear}`,
    heading: 'Berapa lama prospek menunggu dihubungi',
  },
  {
    name: 'campaign',
    path: '/perbandingan?from=2026-08-17&to=2026-09-09',
    heading: 'Sumber',
  },
]

const folder = new URL('../../docs/images/', import.meta.url)
await mkdir(folder, { recursive: true })

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } })
  await page.goto(`${origin}/masuk`)
  await page.getByLabel('Email').fill('akuntan@renovasi.example')
  await page.getByLabel('Kata sandi', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await page.getByRole('heading', { level: 1, name: 'Ringkasan' }).waitFor()

  for (const { name, path, heading } of pictures) {
    await page.goto(origin + path)
    await page.waitForLoadState('networkidle')
    await page.evaluate('document.fonts.ready')
    const file = { path: fileURLToPath(new URL(`${name}.png`, folder)) }
    if (heading === undefined) {
      // Wide enough for the main figures next to the funnel, and just as tall as they are.
      await page.setViewportSize({ width: 1440, height: 1200 })
      await page.screenshot(file)
      await page.setViewportSize({ width: 1200, height: 1000 })
    } else {
      const title = page.getByRole('heading', { level: 2, name: heading, exact: true })
      await page.locator('section', { has: title }).last().screenshot(file)
    }
    console.log(`docs/images/${name}.png`)
  }
} finally {
  await browser.close()
}
