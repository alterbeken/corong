import { randomUUID } from 'node:crypto'

import { expect } from '@playwright/test'

import { addOrganization, csv, lastDays, password, signIn } from './organization.ts'
import { test } from './test.ts'

test('someone who registers can import their leads and see them in the overview', async ({
  page,
}) => {
  const title = (name: string) =>
    expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()
  const open = (name: string) => page.getByRole('link', { name, exact: true }).click()

  await page.goto('/masuk')
  await page.getByRole('link', { name: 'Daftarkan usaha Anda' }).click()
  await title('Daftarkan usaha Anda')
  await page.getByLabel('Nama usaha').fill('Bengkel Sari Motor')
  await page.getByLabel('Nama Anda').fill('Sari Wulandari')
  await page.getByLabel('Email').fill(`sari-${randomUUID()}@bengkelsari.example`)
  await page.getByLabel('Kata sandi', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Buat akun' }).click()
  await title('Ringkasan')
  await expect(page.getByText('Belum ada angka untuk grafik ini.')).toBeVisible()

  // The file names two sources, and an import does not make them up.
  await open('Pengaturan')
  await title('Pengaturan usaha')
  await open('Sumber dan mitra')
  await title('Sumber dan mitra')
  // Partners have a form like it on the same page.
  const sourceForm = page.locator('form').filter({ has: page.getByLabel('Jenis') })
  for (const [name, kind] of [
    ['WhatsApp', 'WhatsApp'],
    ['Iklan Instagram', 'Iklan'],
  ] as const) {
    await sourceForm.getByLabel('Nama').fill(name)
    await sourceForm.getByLabel('Jenis').selectOption(kind)
    await sourceForm.getByRole('button', { name: 'Tambah sumber' }).click()
    await expect(page.getByRole('rowheader', { name, exact: true })).toBeVisible()
  }

  await open('Prospek')
  await title('Prospek')
  await open('Impor')
  await title('Impor prospek')
  await page
    .getByLabel('Berkas CSV')
    .setInputFiles({ name: 'prospek.csv', mimeType: 'text/csv', buffer: Buffer.from(csv()) })
  await page.getByRole('button', { name: 'Periksa berkas' }).click()
  await expect(page.getByText('Belum ada yang disimpan.')).toBeVisible()
  await page.getByRole('button', { name: 'Impor 12 prospek' }).click()
  await title('Impor selesai')

  // Exactly the leads of this file, before and after another one was added.
  await open('Lihat prospek dari impor ini')
  await title('Prospek')
  await expect(page.getByRole('button', { name: 'Hapus filter Impor: prospek.csv' })).toBeVisible()
  await expect(page.getByRole('rowheader')).toHaveCount(12)
  await open('Tambah prospek')
  await page.getByLabel('Nama kontak').fill('Budi Santoso')
  await page.getByLabel('Sumber', { exact: true }).selectOption('WhatsApp')
  await page.getByRole('button', { name: 'Simpan prospek' }).click()
  await title('Budi Santoso')
  await expect(page.getByText(/^Prospek tersimpan, tapi tidak cocok/)).toBeVisible()
  await open('Kembali ke daftar prospek')
  await expect(page.getByRole('rowheader')).toHaveCount(12)
  await page.getByRole('button', { name: 'Hapus semua filter' }).click()
  await expect(page.getByRole('rowheader')).toHaveCount(13)

  await page.goto(`/?${lastDays(30)}`)
  await title('Ringkasan')
  const figure = (label: string) =>
    page
      .locator('dt')
      .filter({ hasText: new RegExp(`^${label}$`) })
      .locator('xpath=..')
  // One of the twelve came in 45 days ago, in the middle of the period before. So that one was
  // only partly recorded, and is not compared with. The one added by hand came in now.
  await expect(figure('Prospek masuk')).toHaveText('Prospek masuk12')
  await expect(page.getByText(/^Belum dibandingkan dengan periode sebelumnya/)).toBeVisible()
  await expect(figure('Menang')).toContainText('3 dari 12')
  // Twelve leads are too few to say that one source does better.
  await expect(page.getByRole('heading', { name: 'Belum menang' })).toBeVisible()
  await expect(page.getByText(/^Memuat/)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Yang menonjol' })).toHaveCount(0)
})

// Everything a new business meets on the way to its first leads, and back again.
test('a file waits for its sources, and can be imported again once its leads are gone', async ({
  page,
  request,
}) => {
  const email = await addOrganization(request, false)
  await signIn(page, email)
  const file = [
    'external_id,created_at,contact_name,source,partner',
    'WEB-1,2026-11-02 09:00,Agus Salim,WhatsApp,',
    'WEB-2,2026-11-03 09:00,Bambang Irawan,Brosur Pasar,Bengkel Pak Darma',
    ',2026-11-04 09:00,Citra Dewi,Brosur Pasar,',
  ].join('\n')
  const check = page.getByRole('button', { name: 'Periksa berkas' })
  const choose = async () => {
    await page.goto('/prospek/impor')
    await page
      .getByLabel('Berkas CSV')
      .setInputFiles({ name: 'prospek.csv', mimeType: 'text/csv', buffer: Buffer.from(file) })
    await check.click()
  }

  await choose()
  await expect(page.getByText('Sumber: “Brosur Pasar”.')).toBeVisible()
  await expect(page.getByText('Mitra: “Bengkel Pak Darma”.')).toBeVisible()
  await expect(page.getByText(/^Lakukan ini sebelum mengimpor/)).toBeVisible()

  // Added in another tab, while the file stays chosen in this one.
  const opened = page.waitForEvent('popup')
  await page.getByRole('link', { name: 'Buka Sumber dan mitra (tab baru)' }).click()
  const settings = await opened
  const sourceForm = settings.locator('form').filter({ has: settings.getByLabel('Jenis') })
  await sourceForm.getByLabel('Nama').fill('Brosur Pasar')
  await sourceForm.getByLabel('Jenis').selectOption('Lainnya')
  await sourceForm.getByRole('button', { name: 'Tambah sumber' }).click()
  await expect(settings.getByRole('rowheader', { name: 'Brosur Pasar' })).toBeVisible()
  const partnerForm = settings.locator('form').filter({ hasNot: settings.getByLabel('Jenis') })
  await partnerForm.getByLabel('Nama').fill('Bengkel Pak Darma')
  await partnerForm.getByRole('button', { name: 'Tambah mitra' }).click()
  await expect(settings.getByRole('rowheader', { name: 'Bengkel Pak Darma' })).toBeVisible()
  await settings.close()

  const importAll = page.getByRole('button', { name: 'Impor 3 prospek' })
  // Without a window there is nothing that tells the page about the way back.
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
  })
  await importAll.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Impor selesai' })).toBeVisible()
  const firstImport = page.url()

  for (const left of [3, 2, 1]) {
    await choose()
    await expect(page.getByRole('alert')).toContainText(`${String(left)} prospeknya masih ada`)
    await page.getByRole('link', { name: 'Lihat prospek dari impor itu' }).click()
    await expect(page.getByRole('rowheader')).toHaveCount(left)
    await page.getByRole('rowheader').first().getByRole('link').click()
    await page.getByRole('button', { name: 'Hapus prospek' }).click()
    await page.getByRole('group').getByRole('button', { name: 'Hapus prospek' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Prospek', exact: true }),
    ).toBeVisible()
  }

  await choose()
  await importAll.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Impor selesai' })).toBeVisible()
  expect(page.url()).not.toBe(firstImport)
  await page.getByRole('link', { name: 'Lihat prospek dari impor ini' }).click()
  await expect(page.getByRole('rowheader')).toHaveCount(3)

  // The link to the first import still tells what it did.
  await page.goto(firstImport)
  await expect(page.getByRole('heading', { level: 1, name: 'Impor selesai' })).toBeVisible()
  await page.getByRole('link', { name: 'Lihat prospek dari impor ini' }).click()
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Tidak ada lagi prospek dari impor ini yang tersimpan.' }),
  ).toBeAttached()
})

test('the phone setting can be switched on while a file is chosen', async ({ page, request }) => {
  await signIn(page, await addOrganization(request, false))
  await page.goto('/prospek/impor')
  const file = [
    'created_at,contact_name,source,contact_phone',
    '2026-11-02 09:00,Agus Salim,WhatsApp,0812-3456-7890',
  ].join('\n')
  await page
    .getByLabel('Berkas CSV')
    .setInputFiles({ name: 'prospek.csv', mimeType: 'text/csv', buffer: Buffer.from(file) })
  const remark = page.getByText(/^Nomor telepon di berkas tidak akan disimpan/)
  await expect(remark).toBeVisible()

  const opened = page.waitForEvent('popup')
  await page.getByRole('link', { name: 'Buka pengaturannya (tab baru)' }).click()
  const settings = await opened
  await settings.getByLabel('Simpan nomor telepon prospek').check()
  await settings.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(settings.getByText('Pengaturan tersimpan.')).toBeVisible()
  await settings.close()

  // Without a window there is nothing that tells the page about the way back.
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  )
  await expect(remark).toBeHidden()

  // The file is still chosen, and its numbers are kept now.
  await page.getByRole('button', { name: 'Periksa berkas' }).click()
  await page.getByRole('button', { name: 'Impor 1 prospek' }).click()
  await page.getByRole('link', { name: 'Lihat prospek dari impor ini' }).click()
  await expect(page.getByRole('link', { name: /^WhatsApp/ })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/6281234567890/,
  )
})
