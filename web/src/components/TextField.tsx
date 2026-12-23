import { useId, type ComponentProps } from 'react'

interface TextFieldProps extends Omit<
  ComponentProps<'input'>,
  'id' | 'className' | 'aria-invalid' | 'aria-describedby'
> {
  label: string
  hint?: string
  error?: string
}

export function TextField({ label, hint, error, ...props }: TextFieldProps) {
  const id = useId()
  const message = error ?? hint

  return (
    <div className="flex max-w-sm flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error !== undefined}
        aria-describedby={message === undefined ? undefined : `${id}-message`}
        className="rounded-nota min-h-9 max-md:min-h-11 border border-karbon px-2.5 py-1.5 placeholder:text-karbon max-sm:text-input read-only:border-dashed disabled:cursor-not-allowed disabled:border-dashed disabled:text-karbon aria-invalid:border-2 aria-invalid:border-stempel"
        {...props}
      />
      {message !== undefined && (
        <p
          id={`${id}-message`}
          className={`text-label ${error === undefined ? 'text-karbon' : 'text-stempel'}`}
        >
          {message}
        </p>
      )}
    </div>
  )
}
