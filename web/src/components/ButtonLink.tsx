import { Link, type LinkProps } from 'react-router'

import { buttonClass, buttonVariants } from './buttonClass'

// For the main thing to do on a page, when doing it starts on another page.
interface ButtonLinkProps extends Omit<LinkProps, 'className'> {
  variant?: 'primary' | 'secondary'
}

export function ButtonLink({ variant = 'primary', ...props }: ButtonLinkProps) {
  return (
    <Link
      className={`${buttonClass} inline-flex items-center ${buttonVariants[variant]}`}
      {...props}
    />
  )
}
