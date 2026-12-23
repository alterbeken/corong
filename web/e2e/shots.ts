// Saves full-page screenshots to web/.shots and fails if a page is wider than
// the screen, throws, or falls back to a system font.
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const routes = ['/styleguide']
const widths = [375, 768, 1440]

const server = await createServer({ server: { port: 0 }, logLevel: 'warn' })
await server.listen()
const origin = server.resolvedUrls?.local[0]
if (origin === undefined) throw new Error('Vite did not report a local URL')

const browser = await chromium.launch()
const problems: string[] = []

try {
  for (const route of routes) {
    for (const width of widths) {
      const name = `${route.slice(1).replaceAll('/', '-') || 'home'}-${String(width)}`
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`))

      await page.goto(new URL(route, origin).href)
      await page.getByRole('heading', { level: 1 }).waitFor()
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
  }
} finally {
  await browser.close()
  await server.close()
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exitCode = 1
}
