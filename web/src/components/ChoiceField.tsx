import { useId, type ComponentProps } from 'react'

import type { Option } from './SelectField'

interface ChoiceFieldProps extends Omit<
  ComponentProps<'input'>,
  'id' | 'type' | 'value' | 'className'
> {
  label: string
  error?: string
  options: Option[]
}

// One of a few answers, all of them in view. For a question that must not have
// an answer before someone gives it.
export function ChoiceField({ label, error, options, ...props }: ChoiceFieldProps) {
  const id = useId()
  return (
    <fieldset
      role="radiogroup"
      aria-required
      aria-invalid={error !== undefined}
      aria-describedby={error === undefined ? undefined : `${id}-message`}
      className="flex min-w-0 max-w-sm flex-col gap-1"
    >
      <legend className="font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-x-6">
        {options.map(({ value, label: text }) => (
          <label
            key={value}
            className="flex min-h-9 w-fit cursor-pointer items-center gap-2 max-md:min-h-11"
          >
            <input
              type="radio"
              value={value}
              className="size-4.5 shrink-0 accent-aksen"
              {...props}
            />
            {text}
          </label>
        ))}
      </div>
      {error !== undefined && (
        <p id={`${id}-message`} className="text-label text-buruk">
          {error}
        </p>
      )}
    </fieldset>
  )
}
