import * as z from 'zod'

import { t } from '../../lib/i18n'

const maxValue = 1_000_000_000_000

// An empty field or whole rupiah, with or without dots between the thousands.
export const amountField = z.string().superRefine((text, context) => {
  if (text.trim() === '') return
  const value = parseAmount(text)
  if (value === undefined) {
    context.addIssue({ code: 'custom', message: t('field.invalidAmount') })
  } else if (value > maxValue) {
    context.addIssue({ code: 'custom', message: t('field.outOfRange') })
  }
})

// Undefined for an empty field and for anything that is not a whole amount.
// 1.275,50 and 1.5 are refused rather than guessed at.
export function parseAmount(text: string): number | undefined {
  const plain = text.trim().replace(/^rp\.?\s*/i, '')
  if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(plain)) return undefined
  return Number(plain.replaceAll('.', ''))
}
