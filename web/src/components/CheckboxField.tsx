import { useId, type ComponentProps } from 'react'

interface CheckboxFieldProps extends Omit<
  ComponentProps<'input'>,
  'id' | 'type' | 'className' | 'aria-describedby'
> {
  label: string
  hint?: string
}

// A single yes or no. The label is part of what can be clicked.
export function CheckboxField({ label, hint, ...props }: CheckboxFieldProps) {
  const id = useId()
  return (
    <div className="flex max-w-prose flex-col gap-1">
      <label
        htmlFor={id}
        className="flex min-h-6 w-fit cursor-pointer items-center gap-2 font-semibold max-md:min-h-11"
      >
        <input
          id={id}
          type="checkbox"
          aria-describedby={hint === undefined ? undefined : `${id}-hint`}
          className="size-4.5 shrink-0 accent-aksen"
          {...props}
        />
        {label}
      </label>
      {hint !== undefined && (
        <p id={`${id}-hint`} className="text-label text-redup">
          {hint}
        </p>
      )}
    </div>
  )
}
