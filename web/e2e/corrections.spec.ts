import { readFile } from 'node:fs/promises'

import { expect, type Page } from '@playwright/test'

import { addOrganization, signIn } from './organization.ts'
import { test } from './test.ts'

// Far from Jakarta, where the organization is. A time that went through the clock
// of the browser would be off by eleven hours or more.
test.use({ timezoneId: 'America/New_York' })

const yesterday = () =>
  new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })

const history = (page: Page) => page.getByRole('list', { name: 'Riwayat' }).getByRole('listitem')

async function addLead(page: Page, name: string, value: string) {
  await page.goto('/prospek/baru')
  await page.getByLabel('Nama kontak').fill(name)
  await page.getByLabel('Sumber').selectOption('WhatsApp')
  await page.getByLabel('Perkiraan nilai').fill(value)
  await page.getByLabel('Masuk kapan').fill(`${yesterday()}T09:00`)
  await page.getByRole('button', { name: 'Simpan prospek' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}

test('a lead gets the times on the clock of the organization, and mistakes can be undone', async ({
  page,
  request,
}) => {
  await signIn(page, await addOrganization(request))
  await addLead(page, 'Budi Telepon', '10.000.000')
  await expect(history(page)).toHaveCount(1)
  await expect(history(page).first()).toContainText('09.00')

  // Lost without a word about whether anyone called.
  await page.getByRole('button', { name: 'Tidak jadi', exact: true }).click()
  await page.getByRole('button', { name: 'Pindahkan', exact: true }).click()
  const question = page.getByRole('radiogroup', { name: 'Sudah sempat dihubungi?' })
  await expect(question.getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(question).toContainText('Pilih salah satu.')
  await question.getByLabel('Ya').check()
  await page.getByRole('radio', { name: 'Harga' }).check()
  await page.getByLabel('Kapan terjadi').fill(`${yesterday()}T10:30`)
  await page.getByRole('button', { name: 'Pindahkan', exact: true }).click()
  await page.getByRole('button', { name: 'Pindahkan ke Tidak jadi' }).click()
  await expect(history(page)).toHaveCount(3)
  await expect(history(page).filter({ hasText: '10.30' })).toHaveCount(2)

  // Back to where it was, one step at a time.
  for (const [stage, left] of [
    ['Dihubungi', 2],
    ['Baru', 1],
  ] as const) {
    await page.getByRole('button', { name: 'Batalkan perpindahan terakhir' }).click()
    await page.getByRole('button', { name: `Kembalikan ke ${stage}` }).click()
    await expect(page.getByText(`Dikembalikan ke ${stage}.`)).toBeVisible()
    await expect(history(page)).toHaveCount(left)
  }
  await expect(page.getByRole('button', { name: 'Batalkan perpindahan terakhir' })).toHaveCount(0)

  // Won without a value: the estimate must not pass for one.
  await page.getByRole('button', { name: 'Tahap atau waktu lain' }).click()
  await page.getByLabel('Tahap berikutnya').selectOption('Menang')
  const final = page.getByLabel('Nilai akhir')
  await expect(final).toHaveValue('10.000.000')
  await final.fill('')
  await page.getByRole('button', { name: 'Pindahkan', exact: true }).click()
  await expect(
    page.getByText('Dicatat tanpa nilai, bisa diisi nanti lewat Ubah data.'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Pindahkan ke Menang' }).click()
  await expect(page.getByText('Dipindahkan ke Menang.')).toBeVisible()
  await expect(page.getByText(/Rp\s10\.000\.000/)).toHaveCount(0)

  // The value comes later, and the name was wrong.
  await page.getByRole('button', { name: 'Ubah data' }).click()
  await page.getByLabel('Nama kontak').fill('Budi Santoso')
  await page.getByLabel('Nilai prospek').fill('7.500.000')
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Budi Santoso' })).toBeVisible()
  await expect(page.getByText(/Rp\s7\.500\.000/)).toBeVisible()

  await page.goto('/pengaturan/aktivitas')
  await expect(page.getByText(/^Mengubah data prospek Budi Santoso/)).toBeVisible()
  await expect(
    page.getByText(/^Membatalkan perpindahan terakhir prospek Budi Santoso/),
  ).toHaveCount(2)
})

test('an exported file brings every stage back in another organization', async ({
  browser,
  page,
  request,
}) => {
  await signIn(page, await addOrganization(request))
  const download = async (from: Page) => {
    await from.goto('/prospek')
    const file = from.waitForEvent('download')
    await from.getByRole('button', { name: 'Unduh CSV' }).click()
    return readFile(await (await file).path(), 'utf8')
  }
  const exported = await download(page)
  expect(exported.trim().split('\r\n')).toHaveLength(13)

  // The other one has the same sources and no leads.
  const context = await browser.newContext()
  const other = await context.newPage()
  await signIn(other, await addOrganization(request, false))
  await other.goto('/prospek/impor')
  await other
    .getByLabel('Berkas CSV')
    .setInputFiles({ name: 'unduhan.csv', mimeType: 'text/csv', buffer: Buffer.from(exported) })
  await other.getByRole('button', { name: 'Periksa berkas' }).click()
  await expect(other.getByText('12 baris tanpa kode')).toBeVisible()
  await expect(other.getByText('Kolom yang tidak dibaca')).toHaveCount(0)
  await other.getByRole('button', { name: 'Impor 12 prospek' }).click()
  await expect(other.getByRole('heading', { level: 1, name: 'Impor selesai' })).toBeVisible()
  const lines = (file: string) => file.trim().split('\r\n').sort()
  expect(lines(await download(other))).toEqual(lines(exported))
  await context.close()
})
