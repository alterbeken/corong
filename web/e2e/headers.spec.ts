import { expect, test } from '@playwright/test'

import { policyComplaint } from './test.ts'

// Not the test from test.ts: this one breaks the policy on purpose.
test('the policy stops scripts and styles that are not files of the app', async ({ page }) => {
  const complaints: string[] = []
  page.on('console', (message) => complaints.push(message.text()))
  await page.goto('/masuk')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Masuk')

  const ran = await page.evaluate(async () => {
    const script = document.createElement('script')
    script.textContent = 'window.name = "ran"'
    document.head.append(script)
    const style = document.createElement('style')
    style.textContent = 'body { opacity: 0.5 }'
    document.head.append(style)
    const elsewhere = await fetch('https://example.com/').catch(() => 'refused')
    return [window.name, getComputedStyle(document.body).opacity, elsewhere]
  })
  expect(ran).toEqual(['', '1', 'refused'])
  const refused = complaints.filter((text) => text.includes(policyComplaint)).join('\n')
  for (const directive of ['script-src', 'style-src', 'connect-src']) {
    expect(refused).toContain(directive)
  }
})

// Browsers send this without asking the API first, and it would count as a sign-in.
test('a page of another site cannot use up sign-ins', async ({ browser, baseURL }) => {
  // The other site is this stack under another name, without its policy.
  const context = await browser.newContext({ bypassCSP: true })
  const page = await context.newPage()
  const other = new URL('/assets/tidak-ada', baseURL)
  other.hostname = `jahat.${other.hostname}`
  await page.goto(other.href)
  const login = new URL('/api/v1/auth/login', baseURL).href
  const answer = page.waitForResponse(login)
  await page.evaluate((url) => fetch(url, { method: 'POST', mode: 'no-cors' }), login)
  expect((await answer).status()).toBe(403)
  await context.close()
})

// Without care the browser is still sending when the answer comes, and then
// reports a lost connection. Just below the limit of an import: of more, the API reads no more.
test('a large file that is refused still gets its answer', async ({ page }) => {
  await page.goto('/masuk')
  const statuses = await page.evaluate(async () => {
    const answers: number[] = []
    for (let i = 0; i < 8; i++) {
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(4_000_000)]), 'besar.csv')
      const headers = { Authorization: 'Bearer kedaluwarsa' }
      const response = await fetch('/api/v1/imports', { method: 'POST', headers, body: form })
      answers.push(response.status)
    }
    return answers
  })
  expect(statuses).toEqual(Array(8).fill(401))
})

test('pages, files and API answers all have the security headers', async ({ request, page }) => {
  await page.goto('/masuk')
  const asset = await page.locator('script[src]').first().getAttribute('src')
  for (const path of ['/', '/masuk', asset ?? '', '/assets/tidak-ada.js', '/api/v1/me']) {
    const headers = (await request.get(path)).headers()
    expect(headers['x-content-type-options'], path).toBe('nosniff')
    expect(headers['referrer-policy'], path).toBe(
      path.startsWith('/api') ? 'no-referrer' : 'same-origin',
    )
    const policy = headers['content-security-policy']
    expect(policy, path).toContain("default-src 'none'")
    expect(policy, path).toContain("frame-ancestors 'none'")
    expect(policy, path).not.toContain('unsafe')
  }
})
