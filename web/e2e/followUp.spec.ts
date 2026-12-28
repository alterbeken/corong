import { expect, type Page } from '@playwright/test'

import { addOrganization, csv, signIn } from './organization.ts'
import { test } from './test.ts'

const row = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })

test('whom to contact goes from the overview to a lead that is taken care of', async ({
  page,
  request,
}) => {
  await signIn(page, await addOrganization(request))
  // Two that nobody called, and two nothing happened to for a week.
  await page.getByRole('link', { name: /^Perlu dihubungi: \d+ prospek$/ }).click()
  await expect(page.getByRole('heading', { name: 'Belum dihubungi (2)' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^Janji follow-up/ })).toHaveCount(0)

  // A double click moves it once.
  const waiting = row(page, 'Pelanggan WhatsApp 6')
  await waiting.getByRole('button', { name: /^Tandai dihubungi/ }).dblclick({ delay: 80 })
  await expect(waiting).toContainText('Dipindahkan ke Dihubungi, dicatat pukul')
  await page.waitForTimeout(700)
  await expect(waiting).toContainText('Dipindahkan ke Dihubungi, dicatat pukul')
  // By mistake, and again.
  await waiting.getByRole('button', { name: /^Batalkan/ }).click()
  await expect(waiting).toContainText('Dikembalikan ke Baru.')
  await page.waitForTimeout(700)
  await waiting.getByRole('button', { name: /^Tandai dihubungi/ }).click()
  await expect(waiting).toContainText('Dipindahkan ke Dihubungi, dicatat pukul')

  await page.getByRole('link', { name: 'Pelanggan WhatsApp 6', exact: true }).click()
  await page.getByLabel('Catatan').fill('Minta <b>dihitung</b> ulang.')
  await page.getByRole('button', { name: 'Simpan catatan' }).click()
  const history = page.getByRole('list', { name: 'Riwayat' }).getByRole('listitem')
  await expect(history.first()).toContainText('Minta <b>dihitung</b> ulang.')
  await page.getByRole('button', { name: 'Pilih tanggal' }).click()
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
  await page.getByLabel('Tanggal follow-up').fill(today)
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByLabel('Tanggal follow-up')).toHaveCount(0)

  await page.goto('/prospek?contact=due')
  await expect(page.getByRole('heading', { name: 'Janji follow-up (1)' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Belum dihubungi (1)' })).toBeVisible()
  await expect(row(page, 'Pelanggan WhatsApp 6')).toContainText('hari ini')

  // Lost for a reason, which the overview counts and opens.
  await page.getByRole('link', { name: 'Pelanggan WhatsApp 6', exact: true }).click()
  await page.getByRole('button', { name: 'Tidak jadi', exact: true }).click()
  await page.getByRole('radio', { name: 'Harga' }).check()
  await page.getByRole('button', { name: 'Pindahkan', exact: true }).click()
  await page.getByRole('button', { name: 'Pindahkan ke Tidak jadi' }).click()
  await expect(page.getByRole('heading', { name: 'Follow-up' })).toHaveCount(0)
  await page.goto(`/?from=${today.slice(0, 4)}-01-01&to=${today}`)
  await page.getByRole('link', { name: '1, buka daftar prospek dengan alasan Harga' }).click()
  await expect(page.getByRole('rowheader')).toHaveCount(1)
  await expect(page.getByRole('rowheader')).toHaveText('Pelanggan WhatsApp 6')
})

test('an import can be taken back, and the same file imported again', async ({ page, request }) => {
  await signIn(page, await addOrganization(request, false))
  const file = { name: 'prospek.csv', mimeType: 'text/csv', buffer: Buffer.from(csv()) }
  const bringIn = async () => {
    await page.goto('/prospek/impor')
    await page.getByLabel('Berkas CSV').setInputFiles(file)
    await page.getByRole('button', { name: 'Periksa berkas' }).click()
    await page.getByRole('button', { name: 'Impor 12 prospek' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Impor selesai' })).toBeVisible()
  }
  await bringIn()
  await page.getByRole('button', { name: 'Hapus semua prospek dari impor ini' }).click()
  const question = page.getByRole('group', { name: 'Hapus 12 prospek dari impor ini?' })
  await expect(question).not.toContainText('di antaranya')
  await question.getByRole('button', { name: 'Hapus 12 prospek' }).click()
  await expect(page.getByText('12 prospek dihapus.')).toBeVisible()
  await page.goto('/prospek')
  await expect(page.getByText('Impor berkas CSV, atau')).toBeVisible()
  await bringIn()
  await page.goto('/pengaturan/aktivitas')
  await expect(page.getByText('Menghapus 12 prospek dari impor prospek.csv')).toBeVisible()
})
