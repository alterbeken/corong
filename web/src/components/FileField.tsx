import type { ComponentProps } from 'react'

import { Field, type FieldProps } from './Field'

type InputProps = Omit<
  ComponentProps<'input'>,
  'id' | 'type' | 'className' | 'aria-invalid' | 'aria-describedby'
>

// The browser's own file input, with its button drawn like a secondary Button.
export function FileField({ label, hint, error, ...props }: FieldProps & InputProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <input
          {...control}
          type="file"
          className="rounded-nota w-full min-w-0 file:mr-3 file:min-h-9 file:cursor-pointer file:rounded-(--radius-nota) file:border file:border-solid file:border-tinta file:bg-transparent file:px-3.5 file:py-1.5 file:font-semibold file:text-tinta hover:file:bg-tinta/8 max-md:file:min-h-11 aria-invalid:text-stempel"
          {...props}
        />
      )}
    </Field>
  )
}
