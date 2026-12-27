import { expect, type Page } from '@playwright/test'

import { addOrganization, lastDays, signIn } from './organization.ts'
import { test } from './test.ts'

const cellsOf = (page: Page, stage: string) =>
  page
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: stage, exact: true }) })
    .getByRole('cell')

test('a source filter gives the same numbers in the funnel and in the list of leads', async ({
  page,
  request,
}) => {
  await signIn(page, await addOrganization(request))
  await page.goto(`/?${lastDays(30)}`)
  const leads = page.locator('dt', { hasText: 'Prospek masuk' }).locator('xpath=..')
  await expect(leads).toContainText('11')
  // The key of the chart is the picked period, in the same words.
  const picked = await page
    .getByRole('search')
    .getByText(/^\d+ \S+( \d+)? \u2013 \d+ \S+ \d+$/)
    .innerText()
  const trend = page.getByRole('region', { name: 'Prospek masuk per hari' })
  // It is only drawn once it is almost on the screen.
  await trend.scrollIntoViewIfNeeded()
  await expect(trend.getByRole('listitem').first()).toHaveText(picked)

  await page.getByRole('button', { name: 'Filter lain' }).click()
  await page.getByRole('combobox', { name: 'Sumber', exact: true }).selectOption('WhatsApp')
  await expect(leads).toContainText('7')
  const funnel = page.locator('section', { hasText: 'Prospek tertahan di mana' })
  await funnel.getByRole('button', { name: 'Lihat sebagai tabel' }).click()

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

  await page.getByRole('link', { name: 'Prospek', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Prospek' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hapus filter Sumber: WhatsApp' })).toBeVisible()
  // Others are about the period, and about loading.
  const count = page.getByRole('status').filter({ hasText: /^\d+ prospek|^Tidak ada prospek/ })
  // The menu leaves the period behind, so the one that was won 45 days ago is there too.
  await expect(count).toHaveText('8 prospek, semuanya ditampilkan.')
  expect(new URL(page.url()).searchParams.has('from')).toBe(false)

  // Every lead of the funnel is in one stage of the list: still there, won, or lost.
  const inStage = { Baru: 1, Dihubungi: 1, Penawaran: 1, Menang: 3, 'Tidak jadi': 2 }
  for (const [stage, number] of Object.entries(inStage)) {
    await page.getByLabel('Tahap sekarang').selectOption(stage)
    await expect(count).toHaveText(`${String(number)} prospek, semuanya ditampilkan.`)
    await expect(page.getByRole('rowheader')).toHaveCount(number)
  }
  await page.getByLabel('Tahap sekarang').selectOption('Memenuhi syarat')
  await expect(count).toHaveText('Tidak ada prospek yang cocok.')

  // A number in the funnel opens the list with exactly those leads.
  await page.getByRole('link', { name: 'Ringkasan', exact: true }).click()
  await page.getByRole('link', { name: /^1 masih jalan.+ sekarang Penawaran$/ }).click()
  await expect(page.getByLabel('Tahap sekarang').locator('option:checked')).toHaveText('Penawaran')
  await expect(page.getByRole('button', { name: 'Hapus filter Sumber: WhatsApp' })).toBeVisible()
  await expect(count).toHaveText('1 prospek, semuanya ditampilkan.')
  expect(new URL(page.url()).search).toContain(lastDays(30))
})
