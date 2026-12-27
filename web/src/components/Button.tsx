import type { ComponentProps } from 'react'

import { buttonClass, buttonVariants } from './buttonClass'

const inactive = 'cursor-not-allowed border-dashed text-redup'

interface ButtonProps extends Omit<ComponentProps<'button'>, 'className' | 'aria-disabled'> {
  variant?: keyof typeof buttonVariants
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
      className={`${buttonClass} ${busy || disabled ? `${inactive} ${variant === 'text' ? 'border-transparent' : 'border-tepi'}` : `cursor-pointer ${buttonVariants[variant]}`}`}
      {...props}
    />
  )
}
