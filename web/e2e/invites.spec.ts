import { randomUUID } from 'node:crypto'

import { expect, type APIRequestContext, type Page } from '@playwright/test'

import { addOrganization, password, signIn } from './organization.ts'
import { test } from './test.ts'

// Mailpit, which keeps every message of the e2e stack.
const mailbox = process.env.E2E_MAIL_URL ?? 'http://localhost:8026'

const title = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()

// The API answers an invite once the mail server has the message, so it is there.
async function openedMail(request: APIRequestContext, address: string) {
  const found = await request.get(`${mailbox}/api/v1/search`, {
    params: { query: `to:"${address}"` },
  })
  const { messages } = (await found.json()) as { messages: { ID: string }[] }
  expect(messages).toHaveLength(1)
  const message = await request.get(`${mailbox}/api/v1/message/${messages[0]?.ID ?? ''}`)
  return (await message.json()) as { Subject: string; Text: string }
}

async function invite(page: Page, address: string, role: string) {
  await page.goto('/pengaturan/anggota')
  await page.getByLabel('Email').fill(address)
  await page.getByLabel('Peran', { exact: true }).selectOption({ label: role })
  await page.getByRole('button', { name: 'Kirim undangan' }).click()
  await expect(page.getByText(`Undangan dikirim ke ${address}.`)).toBeVisible()
}

const linkIn = (text: string) => /http\S+\/undangan#\S+/.exec(text)?.[0] ?? ''

test('someone new is invited, opens the email, joins and is removed again', async ({
  page,
  request,
  browser,
}) => {
  await signIn(page, await addOrganization(request))
  const address = `dewi-${randomUUID()}@bengkelsari.example`
  await invite(page, address, 'Hanya lihat')
  const mail = await openedMail(request, address)
  expect(mail.Subject).toBe('Undangan ke Bengkel Sari Motor di Corong')
  expect(mail.Text).toContain('Sari Wulandari')

  const context = await browser.newContext()
  const guest = await context.newPage()
  const sent: string[] = []
  guest.on('request', (sentRequest) => sent.push(sentRequest.url()))
  await guest.goto(linkIn(mail.Text))
  await title(guest, 'Terima undangan')
  const token = linkIn(mail.Text).split('#')[1] ?? ''
  expect(token).not.toBe('')
  expect(sent.filter((url) => url.split('#')[0]?.includes(token))).toEqual([])
  await guest.getByLabel('Nama Anda').fill('Dewi Lestari')
  await guest.getByLabel('Kata sandi', { exact: true }).fill(password)
  await guest.getByRole('button', { name: 'Buat akun dan bergabung' }).click()
  await title(guest, 'Ringkasan')
  await expect(guest.getByRole('banner')).toContainText('Bengkel Sari Motor')
  await expect(guest.getByRole('banner')).toContainText('Hanya lihat')
  await expect(guest.getByRole('link', { name: 'Pengaturan' })).toHaveCount(0)

  await page.reload()
  await expect(page.getByText('Tidak ada undangan yang menunggu.')).toBeVisible()
  await page.getByRole('button', { name: 'Keluarkan Dewi Lestari' }).click()
  await page
    .getByRole('group', { name: 'Keluarkan Dewi' })
    .getByRole('button', { name: 'Keluarkan' })
    .click()
  await expect(page.getByText('Dewi Lestari sudah dikeluarkan.')).toBeVisible()
  await guest.reload()
  await title(guest, 'Masuk')

  // The link worked once.
  await guest.goto(linkIn(mail.Text))
  await guest.getByRole('button', { name: 'Saya sudah punya akun' }).click()
  await guest.getByLabel('Kata sandi', { exact: true }).fill(password)
  await guest.getByRole('button', { name: 'Bergabung' }).click()
  await title(guest, 'Undangan ini tidak berlaku')
  await context.close()

  await page.goto('/pengaturan/aktivitas')
  for (const text of [
    `Mengundang ${address}, perannya Hanya lihat`,
    'Menerima undangan, perannya Hanya lihat',
    'Mengeluarkan Dewi Lestari, perannya Hanya lihat',
  ]) {
    await expect(page.getByRole('rowheader', { name: text })).toBeVisible()
  }
})

test('someone with an account joins as themselves and switches back', async ({
  page,
  request,
  browser,
}) => {
  await signIn(page, await addOrganization(request))
  const address = await addOrganization(request)
  await invite(page, address, 'Admin')
  await page.goto('/pengaturan')
  await page.getByLabel('Nama usaha').fill('Bengkel Sari Cabang Bekasi')
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByRole('banner')).toContainText('Cabang Bekasi')

  const link = linkIn((await openedMail(request, address)).Text)
  // Whoever sent the invite cannot take it.
  await page.goto(link)
  await page.getByRole('button', { name: 'Terima undangan' }).click()
  await expect(page.getByText('Undangan ini untuk alamat email lain.')).toBeVisible()

  const context = await browser.newContext()
  const guest = await context.newPage()
  await signIn(guest, address)
  await guest.goto(link)
  await expect(guest.getByText(`Anda masuk sebagai ${address}.`)).toBeVisible()
  await guest.getByRole('button', { name: 'Terima undangan' }).click()
  await title(guest, 'Ringkasan')
  await expect(guest.getByRole('banner')).toContainText('Bengkel Sari Cabang Bekasi')

  await guest.getByRole('button', { name: 'Ganti usaha' }).click()
  await guest.getByRole('button', { name: /^Bengkel Sari Motor/ }).click()
  await expect(guest.getByRole('banner')).toContainText('Pemilik')
  await guest.reload()
  await expect(guest.getByRole('banner')).toContainText('Bengkel Sari Motor')
  await context.close()
})
