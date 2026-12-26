import { Link, type LinkProps } from 'react-router'

interface TextLinkProps extends Omit<LinkProps, 'className'> {
  // Part of a sentence. Any other link is as tall as a finger needs on phones.
  inline?: boolean
}

export function TextLink({ inline = false, ...props }: TextLinkProps) {
  return (
    <Link
      className={`rounded-titik font-semibold text-aksen underline underline-offset-2 hover:decoration-2 ${inline ? '' : 'inline-flex items-center max-md:min-h-11'}`}
      {...props}
    />
  )
}
