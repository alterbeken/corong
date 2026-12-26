import type { ReactNode } from 'react'

interface PageHeaderProps {
  title: string
  // One line about what the page is for.
  about?: string
  // The main thing to do here, on the other side.
  action?: ReactNode
  // Such as a link back.
  children?: ReactNode
}

export function PageHeader({ title, about, action, children }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-col items-start gap-1">
        <h1 className="text-judul wrap-anywhere">{title}</h1>
        {about !== undefined && <p className="max-w-prose text-redup">{about}</p>}
        {children}
      </div>
      {action}
    </div>
  )
}
