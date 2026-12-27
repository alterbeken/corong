import { randomUUID } from 'node:crypto'

import { expect, type APIRequestContext, type Page } from '@playwright/test'

export const password = 'kopi tubruk pagi'

// In Jakarta, which is the timezone of a new organization.
const dayBefore = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Jakarta',
  })

const daysAgo = (days: number) => `${dayBefore(days)} 10:00`

// For an address. Which quarter the pages open with, and which of the leads below are in it,
// depends on the day the tests run.
export const lastDays = (days: number) => `from=${dayBefore(days - 1)}&to=${dayBefore(0)}`

// The stage each lead got to, and whether it was lost there.
const whatsapp = ['won', 'won', 'proposal', 'qualified lost', 'contacted', 'new', 'new lost']
const instagram = ['won', 'contacted', 'contacted lost', 'new']

const stages = ['new', 'contacted', 'qualified', 'proposal', 'won']

// Twelve leads. Eleven came in during the last 30 days, three of those were won.
export function csv(): string {
  const row = (source: string, outcome: string, arrived: number, index: number) => {
    const [stage = '', lost] = outcome.split(' ')
    // Every stage takes a day.
    const reached = stages
      .slice(1)
      .map((_, step) => (step < stages.indexOf(stage) ? daysAgo(arrived - step - 1) : ''))
    const lostAt = lost === undefined ? '' : daysAgo(arrived - stages.length)
    const created = daysAgo(arrived)
    return [created, `Pelanggan ${source} ${String(index + 1)}`, source, ...reached, lostAt].join(
      ',',
    )
  }
  return [
    'created_at,contact_name,source,contacted_at,qualified_at,proposal_at,won_at,lost_at',
    ...whatsapp.map((outcome, index) => row('WhatsApp', outcome, 12, index)),
    ...instagram.map((outcome, index) => row('Iklan Instagram', outcome, 9, index)),
    // Came in before the last 30 days, so no number may include it.
    row('WhatsApp', 'won', 45, whatsapp.length),
  ].join('\n')
}

// A new organization with twelve leads, or with none. Gives the email address of its
// owner.
export async function addOrganization(request: APIRequestContext, leads = true): Promise<string> {
  const email = `sari-${randomUUID()}@bengkelsari.example`
  const registered = await request.post('/api/v1/auth/register', {
    headers: { 'X-Corong-Client': 'web' },
    data: {
      email,
      password,
      display_name: 'Sari Wulandari',
      organization_name: 'Bengkel Sari Motor',
    },
  })
  expect(registered.status(), await registered.text()).toBe(201)
  const { access_token: token } = (await registered.json()) as { access_token: string }
  const headers = { Authorization: `Bearer ${token}` }

  for (const [name, kind] of [
    ['WhatsApp', 'whatsapp'],
    ['Iklan Instagram', 'ads'],
  ]) {
    const added = await request.post('/api/v1/sources', { headers, data: { name, kind } })
    expect(added.status(), await added.text()).toBe(201)
  }
  if (!leads) return email
  const imported = await request.post('/api/v1/imports?dry_run=false', {
    headers,
    multipart: { file: { name: 'prospek.csv', mimeType: 'text/csv', buffer: Buffer.from(csv()) } },
  })
  expect(await imported.json()).toMatchObject({ ok_rows: 12, error_rows: 0 })
  return email
}

// The origin is only needed outside the test runner, which knows it.
export async function signIn(page: Page, email: string, origin = '') {
  await page.goto(`${origin}/masuk`)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Kata sandi', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Masuk' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Ringkasan' })).toBeVisible()
}
