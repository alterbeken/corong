import type { FieldValues, Path, UseFormSetError } from 'react-hook-form'

import { ApiError } from './errors'
import { t, type MessageKey } from '../i18n'

// The codes the API gives for a rejected field.
const fieldMessages: Partial<Record<string, MessageKey>> = {
  required: 'field.required',
  invalid_email: 'field.invalidEmail',
  too_short: 'field.passwordTooShort',
  too_long: 'field.tooLong',
  too_common: 'field.passwordTooCommon',
  taken: 'field.taken',
  invalid_phone: 'field.invalidPhone',
  out_of_range: 'field.outOfRange',
  already_member: 'field.alreadyMember',
  invalid_time: 'field.invalidTime',
  in_future: 'field.inFuture',
  too_old: 'problem.too_old',
  out_of_order: 'field.beforeLast',
  after_next: 'field.afterNext',
  unknown_source: 'field.pickOne',
  unknown_partner: 'field.pickOne',
}

// Puts the API's objections next to their fields. Returns false if there was
// nothing this form could show that way.
export function showFieldErrors<Values extends FieldValues>(
  error: unknown,
  names: readonly Path<Values>[],
  setError: UseFormSetError<Values>,
): boolean {
  if (!(error instanceof ApiError)) return false
  let shown = false
  for (const { field, code } of error.fields) {
    const name = names.find((candidate) => candidate === field)
    if (name === undefined) continue
    const message = t(fieldMessages[code] ?? 'field.invalid')
    setError(name, { type: code, message }, { shouldFocus: !shown })
    shown = true
  }
  return shown
}
