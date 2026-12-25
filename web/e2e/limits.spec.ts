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

  // One comes back every second, so several are needed to be sure of a refusal.
  await Promise.all(Array.from({ length: 20 }, () => attempt('198.51.100.1')))
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Kata sandi', { exact: true }).fill('bukan ini sandinya')
  await page.getByRole('button', { name: 'Masuk' }).click()
  await expect(page.getByRole('alert')).toHaveText(
    /^Terlalu banyak permintaan dalam waktu singkat\. Coba lagi dalam \d+ detik\.$/,
  )
})
