import type { ReactNode } from 'react'

export interface TimelineEntry {
  id: string | number
  time: string
  title: ReactNode
  // Who did it, or anything else worth a second line.
  note?: ReactNode
}

// Oldest first. The last entry is where things stand now, so it is bold.
export function Timeline({ label, entries }: { label: string; entries: TimelineEntry[] }) {
  return (
    <ol aria-label={label} className="flex max-w-prose flex-col">
      {entries.map(({ id, time, title, note }, index) => (
        <li
          key={id}
          className="grid gap-x-6 border-garis py-2 not-first:border-t sm:grid-cols-[11rem_1fr]"
        >
          <span className="text-redup tabular-nums max-sm:text-label">{time}</span>
          <div className="min-w-0">
            <p className={index === entries.length - 1 ? 'font-semibold' : ''}>{title}</p>
            {note !== undefined && <p className="text-label wrap-anywhere text-redup">{note}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}
