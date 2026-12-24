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
}

// The label above a control and the hint or error below it.
export function Field({
  label,
  hint,
  error,
  children,
}: FieldProps & { children: (control: ControlProps) => ReactNode }) {
  const id = useId()
  const message = error ?? hint

  return (
    <div className="flex min-w-0 max-w-sm flex-col gap-1">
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
          className={`text-label ${error === undefined ? 'text-karbon' : 'text-stempel'}`}
        >
          {message}
        </p>
      )}
    </div>
  )
}
