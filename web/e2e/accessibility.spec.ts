import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

import { addOrganization, signIn } from './organization.ts'
import { test } from './test.ts'

async function expectNoViolations(page: Page, state: string) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  const serious = violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)
  expect.soft(serious, `${state} at ${String(page.viewportSize()?.width)} px`).toEqual([])
}

const title = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()

// Of every chart. Its button has another name then.
async function showTables(page: Page) {
  const open = page.getByRole('button', { name: 'Lihat sebagai tabel' })
  await expect(open.first()).toBeVisible()
  while ((await open.count()) > 0) await open.first().click()
}

test.describe.configure({ mode: 'parallel' })

// Buttons fade from one color to another. Halfway, their text has too little contrast.
test.use({ contextOptions: { reducedMotion: 'reduce' } })

// Opens a page and checks it once everything has arrived.
async function check(page: Page, path: string, name: string) {
  await page.goto(path)
  await title(page, name)
  // A chart only loads once it is almost on the screen, and its button may come later
  // than the title.
  const chart = page.getByRole('button', { name: 'Lihat sebagai tabel' })
  await expect(async () => {
    if ((await chart.count()) > 0) await chart.first().scrollIntoViewIfNeeded()
    expect(await page.getByText(/^Memuat/).count()).toBe(0)
  }).toPass({ timeout: 5000 })
  await expectNoViolations(page, path)
}

// What a screen reader reads out after a tap on a link is what gets the focus.
test('on phones a new page is named by the focus on its title', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 900 })
  await signIn(page, await addOrganization(request))
  for (const name of ['Asal prospek', 'Respons', 'Prospek', 'Ringkasan']) {
    await page.getByRole('button', { name: 'Buka menu' }).click()
    await page.getByRole('link', { name, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeFocused()
    await expect(page).toHaveTitle(`${name} | Corong`)
  }
})

// On phones the tables are cards and the navigation is a menu.
for (const width of [1280, 375]) {
  test.describe(`at ${String(width)} px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('signed out, no page has a serious accessibility problem', async ({ page }) => {
      for (const [path, name] of [
        ['/masuk', 'Masuk'],
        ['/daftar', 'Daftarkan usaha Anda'],
        ['/undangan#contoh', 'Terima undangan'],
      ] as const) {
        await check(page, path, name)
      }
    })

    test('no report has a serious accessibility problem', async ({ page, request }) => {
      await signIn(page, await addOrganization(request))
      await check(page, '/', 'Ringkasan')
      // On phones it is only drawn once it is almost on the screen.
      await page.getByRole('region', { name: 'Prospek masuk per hari' }).scrollIntoViewIfNeeded()
      // The last one is this period. The one before may have no leads, and a flat line has no height.
      await expect(page.locator('.recharts-line-curve').last()).toBeVisible()
      await showTables(page)
      await page.getByRole('button', { name: 'Cara menghitung' }).click()
      if (width < 768) await page.getByRole('button', { name: /^Periode/ }).click()
      await page.getByRole('button', { name: 'Persempit tanggal' }).click()
      await page.getByRole('button', { name: 'Filter lain' }).click()
      await expectNoViolations(
        page,
        'overview as a table with the period, the filters and the notes open',
      )

      for (const [path, name] of [
        ['/respons', 'Respons'],
        ['/kohort', 'Menang per minggu masuk'],
      ] as const) {
        await check(page, path, name)
        await showTables(page)
        await expectNoViolations(page, `${path} as a table`)
      }

      await check(page, '/asal-prospek', 'Asal prospek')
      await page.getByRole('button', { name: 'Filter ini WhatsApp', exact: true }).click()
      await expect(
        page.getByRole('button', { name: 'Lepas filter WhatsApp', exact: true }),
      ).toBeVisible()
      await expect(page.getByText(/^Memuat/)).toHaveCount(0)
      await expectNoViolations(page, 'comparison with a picked row')
    })

    test('no page about leads has a serious accessibility problem', async ({ page, request }) => {
      await signIn(page, await addOrganization(request))
      await check(page, '/prospek?stage=new', 'Prospek')
      if (width < 768) await page.getByRole('button', { name: /^Periode/ }).click()
      await page.getByRole('button', { name: 'Filter lain' }).click()
      await expect(page.getByLabel('Mitra', { exact: true })).toBeVisible()
      await expectNoViolations(page, 'the filters of the list')
      await page.getByRole('button', { name: 'Hapus filter Tahap sekarang: Baru' }).click()
      await page.getByRole('link', { name: 'Pelanggan WhatsApp 6', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Riwayat' })).toBeVisible()
      await expectNoViolations(page, 'a lead')
      await page.getByRole('button', { name: 'Tidak jadi', exact: true }).click()
      await page.getByRole('button', { name: 'Pilih tanggal' }).click()
      await expectNoViolations(page, 'a lead with the forms open')
      await check(page, '/prospek?contact=due', 'Prospek')
      await check(page, '/prospek/baru', 'Tambah prospek')
      await check(page, '/prospek/impor', 'Impor prospek')
    })

    test('no settings page has a serious accessibility problem', async ({ page, request }) => {
      await signIn(page, await addOrganization(request))
      await check(page, '/pengaturan', 'Pengaturan usaha')
      await check(page, '/pengaturan/anggota', 'Anggota dan undangan')
      await check(page, '/pengaturan/sumber', 'Sumber dan mitra')
      await check(page, '/pengaturan/aktivitas', 'Catatan aktivitas')
      await check(page, '/pengaturan/api', 'API key')
      await page.getByLabel('Nama', { exact: true }).fill('Formulir situs')
      await page.getByLabel('Wajibkan tanda tangan').check()
      await page.getByRole('button', { name: 'Buat API key' }).click()
      await expect(page.getByText('Rahasia tanda tangan')).toBeVisible()
      await page.getByRole('button', { name: 'Cabut Formulir situs' }).click()
      await expectNoViolations(page, 'a new API key and a question')
    })
  })
}
