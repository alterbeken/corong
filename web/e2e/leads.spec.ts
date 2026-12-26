import { expect } from '@playwright/test'

import { addOrganization, signIn } from './organization.ts'
import { test } from './test.ts'

test('phones fold the filters of the list away, wide screens do not', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, await addOrganization(request))
  await page.goto('/prospek')
  const first = page.getByRole('rowheader').first()
  await expect(first).toBeInViewport({ ratio: 1 })
  const stage = page.getByLabel('Tahap sekarang')
  await expect(stage).toBeHidden()

  // With the keyboard, because a folded field must not be on the way either.
  const open = page.getByRole('button', { name: 'Filter', exact: true })
  await open.focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Unduh CSV' })).toBeFocused()
  await open.press('Enter')
  await page.keyboard.press('Tab')
  await expect(stage).toBeFocused()
  await stage.selectOption('Menang')
  await expect(page.getByRole('rowheader')).toHaveCount(4)

  await page.getByRole('button', { name: 'Tutup filter' }).click()
  await expect(stage).toBeHidden()
  await expect(page.getByRole('button', { name: 'Filter, 1 aktif' })).toBeVisible()

  await page.setViewportSize({ width: 768, height: 900 })
  await expect(stage).toBeVisible()
  await expect(page.getByRole('button', { name: /^Filter|^Tutup filter/ })).toBeHidden()
})
