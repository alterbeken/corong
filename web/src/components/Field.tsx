import { useId, type ReactNode } from 'react'

interface ControlProps {
  id: string
  'aria-invalid': boolean
  'aria-describedby': string | undefined
}

export interface FieldProps {
  label: string
  hint?: string
  error?: string
  // As wide as running text, for more than a few words.
  wide?: boolean
}

// The label above a control and the hint or error below it.
export function Field({
  label,
  hint,
  error,
  wide = false,
  children,
}: FieldProps & { children: (control: ControlProps) => ReactNode }) {
  const id = useId()
  const message = error ?? hint

  return (
    <div className={`flex min-w-0 flex-col gap-1 ${wide ? 'max-w-prose' : 'max-w-sm'}`}>
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children({
        id,
        'aria-invalid': error !== undefined,
        'aria-describedby': message === undefined ? undefined : `${id}-message`,
      })}
      {message !== undefined && (
        <p
          id={`${id}-message`}
          className={`text-label ${error === undefined ? 'text-redup' : 'text-buruk'}`}
        >
          {message}
        </p>
      )}
    </div>
  )
}
