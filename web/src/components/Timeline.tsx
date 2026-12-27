import type { ReactNode } from 'react'

export interface TimelineEntry {
  id: string | number
  time: string
  title: ReactNode
  // Who did it, or anything else worth a second line.
  note?: ReactNode
  // Something written in between. It is not where things stand.
  aside?: boolean
}

// Oldest first. The last entry that is no aside is where things stand now, so it is bold.
export function Timeline({ label, entries }: { label: string; entries: TimelineEntry[] }) {
  const latest = entries.findLastIndex(({ aside }) => aside !== true)
  return (
    <ol aria-label={label} className="flex max-w-prose flex-col">
      {entries.map(({ id, time, title, note }, index) => (
        <li
          key={id}
          className="grid gap-x-6 border-garis py-2 not-first:border-t sm:grid-cols-[11rem_1fr]"
        >
          <span className="text-redup tabular-nums max-sm:text-label">{time}</span>
          <div className="min-w-0">
            <div className={index === latest ? 'font-semibold' : ''}>{title}</div>
            {note !== undefined && (
              <div className="text-label wrap-anywhere text-redup">{note}</div>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}
