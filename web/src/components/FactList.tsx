import { Fragment, type ReactNode } from 'react'

export interface Fact {
  label: string
  value: ReactNode
}

// What is known about one thing, as label and value pairs.
export function FactList({ facts }: { facts: Fact[] }) {
  return (
    <dl className="grid max-w-prose grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
      {facts.map(({ label, value }) => (
        <Fragment key={label}>
          <dt className="text-karbon">{label}</dt>
          <dd className="min-w-0 wrap-anywhere tabular-nums">{value}</dd>
        </Fragment>
      ))}
    </dl>
  )
}
