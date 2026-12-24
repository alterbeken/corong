import { Link, type LinkProps } from 'react-router'

import { buttonClass } from './buttonClass'

// For the main thing to do on a page, when doing it starts on another page.
export function ButtonLink(props: Omit<LinkProps, 'className'>) {
  return (
    <Link
      className={`${buttonClass} inline-flex items-center border-tinta bg-tinta text-kertas hover:bg-tinta/90`}
      {...props}
    />
  )
}
