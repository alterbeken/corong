import type { ReactNode } from 'react'

interface EmptyStateProps {
  title: string
  // What has to happen before something shows up here.
  children: ReactNode
}

// Goes in a card, where it is a box of its own.
export function EmptyState({ title, children }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-start gap-1.5 rounded-unsur bg-latar p-4 *:max-w-prose sm:px-5">
      <p className="font-semibold">{title}</p>
      {children}
    </div>
  )
}
