import { randomUUID } from 'node:crypto'

import { expect } from '@playwright/test'

import { csv, lastDays, password } from './organization.ts'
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
  await open('Lihat 12 prospek dari impor ini')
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
