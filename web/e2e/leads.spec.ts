import { expect } from '@playwright/test'

import { addOrganization, signIn } from './organization.ts'
import { test } from './test.ts'

test('phones fold the period of the list away, wide screens do not', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, await addOrganization(request))
  await page.goto('/prospek?period=all')
  await expect(page.getByRole('rowheader').first()).toBeInViewport({ ratio: 1 })
  const period = page.getByRole('button', { name: /^Periode/ })
  const quarters = page.getByRole('group', { name: 'Periode' })
  const stage = page.getByLabel('Tahap sekarang')
  await expect(quarters).toBeHidden()

  // With the keyboard, because a folded field must not be on the way either.
  await period.focus()
  await page.keyboard.press('Tab')
  await expect(stage).toBeFocused()
  await period.press('Enter')
  const all = quarters.getByRole('button', { name: 'Semua waktu', pressed: true })
  await expect(all).toBeVisible()
  await all.press('Enter')
  await expect(quarters).toBeHidden()
  await expect(period).toBeFocused()

  await stage.selectOption('Menang')
  await expect(page.getByRole('rowheader')).toHaveCount(4)
  // The button is gone, and the focus must not be on what is folded away.
  await page.getByRole('button', { name: 'Hapus semua filter' }).press('Enter')
  await expect(period).toBeFocused()

  await page.setViewportSize({ width: 768, height: 900 })
  await expect(quarters).toBeVisible()
  await expect(period).toBeHidden()
})
