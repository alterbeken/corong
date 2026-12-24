import type { ComponentProps } from 'react'

import { controlClass } from './controlClass'
import { Field, type FieldProps } from './Field'

export interface Option {
  value: string
  label: string
}

interface SelectFieldProps
  extends
    FieldProps,
    Omit<ComponentProps<'select'>, 'id' | 'className' | 'aria-invalid' | 'aria-describedby'> {
  options: Option[]
  // The choice with an empty value, for example "Semua sumber".
  placeholder?: string
}

export function SelectField({
  label,
  hint,
  error,
  options,
  placeholder,
  ...props
}: SelectFieldProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <select {...control} className={controlClass} {...props}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map(({ value, label: text }) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}
