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
