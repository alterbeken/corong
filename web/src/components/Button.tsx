import type { ComponentProps } from 'react'

const variants = {
  primary: 'border-tinta bg-tinta text-kertas enabled:hover:bg-tinta/90',
  secondary: 'border-tinta text-tinta enabled:hover:bg-tinta/8',
}

interface ButtonProps extends Omit<ComponentProps<'button'>, 'className'> {
  variant?: keyof typeof variants
}

export function Button({ variant = 'primary', type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={`rounded-nota min-h-9 cursor-pointer border px-3.5 py-1.5 font-semibold disabled:cursor-not-allowed disabled:border-dashed disabled:border-karbon disabled:bg-transparent disabled:text-karbon ${variants[variant]}`}
      {...props}
    />
  )
}
