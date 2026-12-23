import { Link, type LinkProps } from 'react-router'

export function TextLink(props: Omit<LinkProps, 'className'>) {
  return (
    <Link
      className="rounded-nota font-semibold underline underline-offset-2 hover:decoration-2"
      {...props}
    />
  )
}
