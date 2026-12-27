import type { ComponentProps } from 'react'

import { controlClass } from './controlClass'
import { Field, type FieldProps } from './Field'

type TextAreaProps = Omit<
  ComponentProps<'textarea'>,
  'id' | 'className' | 'aria-invalid' | 'aria-describedby'
>

// For more than one line of text. It grows with what is written where the browser can do that.
export function TextAreaField({ label, hint, error, wide, ...props }: FieldProps & TextAreaProps) {
  return (
    <Field label={label} hint={hint} error={error} wide={wide}>
      {(control) => (
        <textarea
          {...control}
          rows={2}
          className={`${controlClass} field-sizing-content max-h-60 resize-y`}
          {...props}
        />
      )}
    </Field>
  )
}
