import type { ComponentPropsWithoutRef } from 'react'

const tones = {
  plain: 'bg-kartu',
  // A remark about the numbers.
  note: 'bg-catatan',
  info: 'bg-info',
}

interface CardProps extends Omit<ComponentPropsWithoutRef<'section'>, 'className'> {
  // A section needs a name. Without one it is a div.
  as?: 'section' | 'div'
  tone?: keyof typeof tones
}

// The white box that everything on a page is in, one for each thing it is about.
export function Card({ as: Tag = 'section', tone = 'plain', ...props }: CardProps) {
  return (
    <Tag
      className={`flex min-w-0 flex-col gap-4 rounded-kartu p-4 sm:px-6 sm:py-5 ${tones[tone]}`}
      {...props}
    />
  )
}
