import type { ComponentProps } from 'react'

const variants = {
  primary: 'border-tinta bg-tinta text-kertas enabled:hover:bg-tinta/90',
  secondary: 'border-tinta text-tinta enabled:hover:bg-tinta/8',
  // For what cannot be undone. The label has to say what it does.
  danger: 'border-stempel bg-stempel text-kertas enabled:hover:bg-stempel/90',
}

const inactive = 'cursor-not-allowed border-dashed border-karbon text-karbon'

interface ButtonProps extends Omit<ComponentProps<'button'>, 'className' | 'aria-disabled'> {
  variant?: keyof typeof variants
  // Its action is running. Unlike disabled this keeps the keyboard focus.
  busy?: boolean
}

export function Button({
  variant = 'primary',
  type = 'button',
  busy = false,
  disabled = false,
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        // Also stops a submit button from sending the form again.
        if (busy) event.preventDefault()
        else onClick?.(event)
      }}
      className={`rounded-nota min-h-9 border max-md:min-h-11 px-3.5 py-1.5 font-semibold ${busy || disabled ? inactive : `cursor-pointer ${variants[variant]}`}`}
      {...props}
    />
  )
}
