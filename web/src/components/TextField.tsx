import type { ComponentProps } from 'react'

import { controlClass } from './controlClass'
import { Field, type FieldProps } from './Field'

type InputProps = Omit<
  ComponentProps<'input'>,
  'id' | 'className' | 'aria-invalid' | 'aria-describedby'
>

// The read-only style is not shared: in CSS a select always counts as read-only.
export function TextField({ label, hint, error, ...props }: FieldProps & InputProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <input {...control} className={`${controlClass} read-only:border-dashed`} {...props} />
      )}
    </Field>
  )
}
