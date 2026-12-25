import { randomUUID } from 'node:crypto'

import { expect } from '@playwright/test'

import { test } from './test.ts'

// Runs after all other tests, see playwright.config.ts: from here on nobody at
// this address can sign in for a while.
test('too many wrong passwords stop, whatever X-Forwarded-For says', async ({ page, request }) => {
  await page.goto('/masuk')
  const email = `tidak-ada-${randomUUID()}@bengkelsari.example`
  const attempt = (address: string) =>
    request.post('/api/v1/auth/login', {
      headers: { 'X-Forwarded-For': address },
      data: { email, password: 'bukan ini sandinya' },
    })

  // More than RATE_LIMIT_SIGN_IN in docker-compose.e2e.yml, each from another address.
  const statuses: number[] = []
  for (let round = 0; round < 8; round++) {
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, i) => attempt(`198.51.${String(100 + round)}.${String(i)}`)),
    )
    statuses.push(...answers.map((answer) => answer.status()))
  }
  expect(new Set(statuses)).toEqual(new Set([401, 429]))
  expect(statuses.filter((status) => status === 401).length).toBeLessThan(100)

  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Kata sandi', { exact: true }).fill('bukan ini sandinya')
  // An attempt comes back every second, and the form may be the one to get it.
  await expect(async () => {
    await Promise.all(Array.from({ length: 5 }, () => attempt('198.51.100.1')))
    await page.getByRole('button', { name: 'Masuk' }).click()
    await expect(page.getByRole('alert')).toHaveText(
      /^Terlalu banyak permintaan dalam waktu singkat\. Coba lagi dalam \d+ detik\.$/,
      { timeout: 2_000 },
    )
  }).toPass({ timeout: 30_000 })
})

test('behind a load balancer the address it adds counts, not what the client sent', async ({
  request,
}) => {
  test.skip(process.env.E2E_BASE_URL !== undefined, 'needs the stack of make e2e')
  const attempt = (forwarded: string) =>
    request.post('http://localhost:8089/api/v1/auth/login', {
      headers: { 'X-Forwarded-For': forwarded },
      data: { email: 'tidak-ada@bengkelsari.example', password: 'bukan ini sandinya' },
    })
  const statuses: number[] = []
  for (let round = 0; round < 5; round++) {
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        attempt(`198.51.${String(100 + round)}.${String(i)}, 203.0.113.9`),
      ),
    )
    statuses.push(...answers.map((answer) => answer.status()))
  }
  expect(statuses).toContain(429)
  // Another client behind the same balancer still has all of its attempts.
  expect((await attempt('203.0.113.10')).status()).toBe(401)
})
