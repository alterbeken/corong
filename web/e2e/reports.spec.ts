import { randomUUID } from 'node:crypto'

import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

const password = 'kopi tubruk pagi'
const email = `sari-${randomUUID()}@bengkelsari.example`

// Days ago at 10:00 in Jakarta, which is the timezone of a new organization.
function daysAgo(days: number): string {
  const day = new Date(Date.now() - days * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Jakarta',
  })
  return `${day} 10:00`
}

// The stage each lead got to, and whether it was lost there.
const whatsapp = ['won', 'won', 'proposal', 'qualified lost', 'contacted', 'new', 'new lost']
const instagram = ['won', 'contacted', 'contacted lost', 'new']

const stages = ['new', 'contacted', 'qualified', 'proposal', 'won']

function csv(): string {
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

async function addOrganization(request: APIRequestContext) {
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
  const imported = await request.post('/api/v1/imports?dry_run=false', {
    headers,
    multipart: { file: { name: 'prospek.csv', mimeType: 'text/csv', buffer: Buffer.from(csv()) } },
  })
  expect(await imported.json()).toMatchObject({ ok_rows: 12, error_rows: 0 })
}

async function signIn(page: Page) {
  await page.goto('/masuk')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Kata sandi', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Masuk' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Ringkasan' })).toBeVisible()
}

const cellsOf = (page: Page, stage: string) =>
  page
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: stage, exact: true }) })
    .getByRole('cell')

test('a source filter gives the same numbers in the funnel and in the list of leads', async ({
  page,
  request,
}) => {
  await addOrganization(request)
  await signIn(page)
  const leads = page.locator('dt', { hasText: 'Prospek masuk' }).locator('xpath=..')
  await expect(leads).toContainText('11')

  await page.getByLabel('Sumber').selectOption('WhatsApp')
  await expect(leads).toContainText('7')
  await page.getByRole('link', { name: 'Buka corong lengkap' }).click()
  await expect(page.getByLabel('Sumber')).toHaveValue(/.+/)
  await page.getByRole('button', { name: 'Lihat sebagai tabel' }).click()

  // Reached, from the stage before, from all, lost here, still here.
  const table = {
    'Prospek masuk': ['7', '\u2013', '100,0%', '1', '1'],
    Dihubungi: ['5', '71,4%', '71,4%', '0', '1'],
    'Memenuhi syarat': ['4', '80,0%', '57,1%', '1', '0'],
    Penawaran: ['3', '75,0%', '42,9%', '0', '1'],
    Menang: ['2', '66,7%', '28,6%', '0', '0'],
  }
  for (const [stage, numbers] of Object.entries(table)) {
    await expect(cellsOf(page, stage).nth(4)).toBeVisible()
    expect((await cellsOf(page, stage).allTextContents()).slice(0, 5)).toEqual(numbers)
  }

  await page.getByRole('link', { name: 'Lihat daftar prospeknya' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Prospek' })).toBeVisible()
  await expect(page.getByLabel('Sumber').locator('option:checked')).toHaveText('WhatsApp')
  // The first one is always there, a second one comes and goes while loading.
  const count = page.getByRole('status').first()
  await expect(count).toHaveText('7 prospek, semuanya ditampilkan.')

  // Every lead of the funnel is in one stage of the list: still there, won, or lost.
  const inStage = { Baru: 1, Dihubungi: 1, Penawaran: 1, Menang: 2, 'Tidak jadi': 2 }
  for (const [stage, number] of Object.entries(inStage)) {
    await page.getByLabel('Tahap').selectOption(stage)
    await expect(count).toHaveText(`${String(number)} prospek, semuanya ditampilkan.`)
    await expect(page.getByRole('rowheader')).toHaveCount(number)
  }
  await page.getByLabel('Tahap').selectOption('Memenuhi syarat')
  await expect(count).toHaveText('Tidak ada prospek yang cocok.')
})
