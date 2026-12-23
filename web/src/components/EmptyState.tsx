import type { ReactNode } from 'react'

interface EmptyStateProps {
  title: string
  // What has to happen before something shows up here.
  children: ReactNode
}

export function EmptyState({ title, children }: EmptyStateProps) {
  return (
    <div className="flex max-w-prose flex-col items-start gap-2 border-y border-karbon py-4">
      <p className="font-semibold">{title}</p>
      {children}
    </div>
  )
}
