// Measures every report with Lighthouse and prints a table for docs/performance.md.
// Needs a production build with the demo data behind it, see there. With names after
// it only those pages: make lighthouse PAGES='Timing Cohorts'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, type BrowserContext } from '@playwright/test'

import { signIn } from './organization.ts'

const origin = process.env.E2E_BASE_URL ?? 'http://localhost:5180'
const email = process.env.LIGHTHOUSE_EMAIL ?? 'pemilik@biliar.example'
const version = process.env.LIGHTHOUSE_VERSION
if (version === undefined) throw new Error('run it with make lighthouse, which has the version')
const runs = 3
const port = 9333

const pages = {
  Overview: '/',
  Funnel: '/corong',
  Speed: '/kecepatan',
  Comparison: '/perbandingan',
  Timing: '/waktu',
  Cohorts: '/kohort',
}

interface Audits {
  finalDisplayedUrl: string
  categories: Record<'performance' | 'accessibility', { score: number | null }>
  audits: Record<string, { numericValue?: number } | undefined>
}

const folder = mkdtempSync(join(tmpdir(), 'corong-lighthouse-'))
// Playwright holds back every new tab until it has had a look at it, and here it would be
// waiting for Lighthouse meanwhile. So it only says where the browser is.
const found = await chromium.launchServer()
const executable = found.process().spawnfile
await found.close()
const browser = spawn(
  executable,
  [`--remote-debugging-port=${String(port)}`, `--user-data-dir=${join(folder, 'profile')}`],
  { stdio: 'ignore' },
)

async function connect() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${String(port)}`)
    } catch (error) {
      if (attempt === 50) throw error
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
}

// Connected only for as long as it takes.
async function inBrowser(action: (context: BrowserContext) => Promise<unknown>) {
  const connection = await connect()
  const [context] = connection.contexts()
  if (context === undefined) throw new Error('the browser has no profile')
  await action(context)
  await connection.close()
}

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? NaN

function measure(path: string, desktop: boolean): number[] {
  const output = join(folder, 'report.json')
  const command = [
    `npx --yes lighthouse@${version ?? ''} ${origin}${path} --port=${String(port)}`,
    // Keeps the session.
    '--disable-storage-reset --only-categories=performance,accessibility',
    desktop ? '--preset=desktop' : '',
    `--output=json --output-path="${output}" --quiet --no-enable-error-reporting`,
  ].join(' ')
  const { status, stderr } = spawnSync(command, { shell: true, encoding: 'utf8' })
  if (status !== 0) throw new Error(stderr)
  const report = JSON.parse(readFileSync(output, 'utf8')) as Audits
  const { categories, audits } = report
  // Without a session it would be the sign-in page that gets the score.
  if (new URL(report.finalDisplayedUrl).pathname !== path) throw new Error(`${path} went elsewhere`)
  const value = (audit: string) => audits[audit]?.numericValue ?? NaN
  return [
    (categories.performance.score ?? NaN) * 100,
    (categories.accessibility.score ?? NaN) * 100,
    value('first-contentful-paint') / 1000,
    value('largest-contentful-paint') / 1000,
    value('total-blocking-time'),
    value('cumulative-layout-shift'),
    value('total-byte-weight') / 1000,
  ]
}

try {
  await inBrowser(async (context) => {
    const page = await context.newPage()
    await signIn(page, email, origin)
    await page.close()
  })
  const names = process.argv.slice(2)

  for (const desktop of [false, true]) {
    console.log(`\n${desktop ? 'Desktop' : 'Phone'}\n`)
    console.log('| Page | Performance | Accessibility | FCP | LCP | TBT | CLS | Transferred |')
    console.log('| --- | --- | --- | --- | --- | --- | --- | --- |')
    for (const [name, path] of Object.entries(pages)) {
      if (names.length > 0 && !names.includes(name)) continue
      const results: number[][] = []
      for (let run = 0; run < runs; run++) {
        // Keeping the session also keeps the files of the run before.
        await inBrowser(async (context) => {
          const page = await context.newPage()
          await (await context.newCDPSession(page)).send('Network.clearBrowserCache')
          await page.close()
        })
        results.push(measure(path, desktop))
      }
      const [performance = [], ...others] = [0, 1, 2, 3, 4, 5, 6].map((column) =>
        results.map((result) => result[column] ?? NaN),
      )
      const [accessible = NaN, fcp = NaN, lcp = NaN, tbt = NaN, cls = NaN, size = NaN] =
        others.map(middle)
      const scores = `${middle(performance).toFixed(0)} (${performance.map((one) => one.toFixed(0)).join(', ')})`
      console.log(
        `| ${name} | ${scores} | ${accessible.toFixed(0)} | ${fcp.toFixed(1)} s | ${lcp.toFixed(1)} s | ${tbt.toFixed(0)} ms | ${cls.toFixed(3)} | ${size.toFixed(0)} kB |`,
      )
    }
  }
} finally {
  browser.kill()
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
