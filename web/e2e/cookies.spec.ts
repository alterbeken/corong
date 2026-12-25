import { randomUUID } from 'node:crypto'

import { expect, type APIRequest, type Page } from '@playwright/test'

import { password, signIn } from './organization.ts'
import { test } from './test.ts'

const cookieName = /^(?:__Host-)?corong_refresh=([^;]+)/

// Registers without a browser and gives what an attacker has: their own refresh token.
// Their next request with it is a sign-in as them.
// Each call has cookies of its own, because registering ends the session it finds.
async function register(api: APIRequest, baseURL: string) {
  const email = `sari-${randomUUID()}@bengkelsari.example`
  const request = await api.newContext({ baseURL })
  const response = await request.post('/api/v1/auth/register', {
    data: { email, password, display_name: 'Sari', organization_name: `Bengkel ${email}` },
  })
  expect(response.status(), await response.text()).toBe(201)
  const token = cookieName.exec(response.headers()['set-cookie'] ?? '')?.[1]
  expect(token).toBeDefined()
  await request.dispose()
  return { email, token: token ?? '' }
}

// Everything a script on a sibling subdomain can try.
async function plant(page: Page, sibling: string, token: string) {
  // Not a page of the app, which would use up the token itself.
  await page.goto(`${sibling}/assets/tidak-ada`)
  await page.evaluate((value) => {
    for (const name of ['corong_refresh', '__Host-corong_refresh', '__host-corong_refresh']) {
      for (const path of ['/', '/api/v1/auth', '/api/v1/auth/refresh', '/api/v1/auth/logout']) {
        for (const domain of ['; Domain=corong.localhost', '']) {
          document.cookie = `${name}=${value}; Path=${path}; Secure${domain}`
        }
      }
    }
  }, token)
  const planted = await page.context().cookies(`${sibling}/api/v1/auth/refresh`)
  expect(planted.length, 'the browser took some of them').toBeGreaterThan(0)
}

async function refresh(api: APIRequest, baseURL: string, token: string): Promise<number> {
  const request = await api.newContext({ baseURL })
  const response = await request.post('/api/v1/auth/refresh', {
    headers: { 'X-Corong-Client': 'web', Cookie: `__Host-corong_refresh=${token}` },
  })
  await request.dispose()
  return response.status()
}

// Browsers resolve every name below localhost to this machine, and treat two of
// them like two subdomains of one site.
test('a cookie from a sibling subdomain neither signs anyone in nor saves their session', async ({
  page,
  playwright,
  baseURL: origin,
}) => {
  const baseURL = origin ?? ''
  const api = playwright.request
  const { port } = new URL(baseURL)
  const app = `http://app.corong.localhost:${port}`
  const sibling = `http://jahat.corong.localhost:${port}`
  const attacker = await register(api, baseURL)
  const victim = await register(api, baseURL)

  await plant(page, sibling, attacker.token)
  await page.goto(app)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Masuk')

  await signIn(page, victim.email, app)
  await expect(page.getByText(`Bengkel ${victim.email}`)).toBeVisible()
  await plant(page, sibling, attacker.token)
  await page.goto(app)
  await expect(page.getByText(`Bengkel ${victim.email}`)).toBeVisible()

  const own = (await page.context().cookies(app)).find(({ httpOnly }) => httpOnly)
  const answer = page.waitForResponse('**/api/v1/auth/logout')
  await page.getByRole('button', { name: 'Keluar' }).click()
  expect((await answer).status()).toBe(204)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Masuk')
  // It ended this session, and not the one of the planted cookie.
  expect(await refresh(api, baseURL, own?.value ?? '')).toBe(401)
  expect(await refresh(api, baseURL, attacker.token)).toBe(200)
})
