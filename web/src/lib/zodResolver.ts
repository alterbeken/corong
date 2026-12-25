import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form'
import { config, type ZodType } from 'zod'

// Zod would compile schemas with new Function, which the Content-Security-Policy
// forbids. It tries anyway, and the browser reports every try.
config({ jitless: true })

// Connects a zod schema to a form without nested fields. Each field shows its
// first problem.
export function zodResolver<Values extends FieldValues>(
  schema: ZodType<Values, Values>,
): Resolver<Values> {
  return (values) => {
    const parsed = schema.safeParse(values)
    if (parsed.success) return { values: parsed.data, errors: {} }

    const errors: Record<string, { type: string; message: string }> = {}
    for (const { path, code, message } of parsed.error.issues) {
      errors[String(path[0])] ??= { type: code, message }
    }
    return { values: {}, errors: errors as FieldErrors<Values> }
  }
}
