import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form'
import { config, type ZodType } from 'zod'

import { t } from './i18n'

// Zod would compile schemas with new Function, which the Content-Security-Policy
// forbids. It tries anyway, and the browser reports every try.
config({ jitless: true })

// Connects a zod schema to a form without nested fields. Each field shows its
// first problem. A time that is only half filled in has the value of an empty one,
// so that is asked of the input itself.
export function zodResolver<Values extends FieldValues>(
  schema: ZodType<Values, Values>,
): Resolver<Values> {
  return (values, _context, { fields }) => {
    const errors: Record<string, { type: string; message: string }> = {}
    for (const [name, { ref }] of Object.entries(fields)) {
      if (
        ref instanceof HTMLInputElement &&
        ref.type === 'datetime-local' &&
        ref.validity.badInput
      ) {
        errors[name] = { type: 'bad_input', message: t('field.incompleteTime') }
      }
    }
    const parsed = schema.safeParse(values)
    if (parsed.success && Object.keys(errors).length === 0) {
      return { values: parsed.data, errors: {} }
    }

    for (const { path, code, message } of parsed.error?.issues ?? []) {
      errors[String(path[0])] ??= { type: code, message }
    }
    return { values: {}, errors: errors as FieldErrors<Values> }
  }
}
