import { formatDays } from '../../lib/format'
import type { Period } from './filters'

// Says which bar belongs to which period.
export function PeriodKey({ current, previous }: { current: Period; previous?: Period }) {
  return (
    <ul className="flex flex-wrap gap-x-5 text-label">
      <li>
        <span
          aria-hidden="true"
          className="mr-1.5 inline-block h-3 w-6 rounded-titik bg-aksen align-middle"
        />
        {formatDays(current.from, current.to)}
      </li>
      {previous !== undefined && (
        <li className="text-redup">
          <span
            aria-hidden="true"
            className="mr-1.5 inline-block h-1 w-6 rounded-titik bg-tepi align-middle"
          />
          {formatDays(previous.from, previous.to)}
        </li>
      )}
    </ul>
  )
}

interface PeriodBarsProps {
  value: number
  previous?: number
  // The value that fills the whole width.
  widest: number
  // For what is missing rather than reached.
  hollow?: boolean
}

// This period above the previous one. Repeats numbers that stand beside it, so
// screen readers skip it.
export function PeriodBars({ value, previous, widest, hollow = false }: PeriodBarsProps) {
  const width = (part: number) => ({
    width: `${String(widest === 0 ? 0 : (part / widest) * 100)}%`,
  })
  return (
    <span aria-hidden="true" className="block">
      <span
        className={`block h-4 rounded-titik ${hollow && value > 0 ? 'border-2 border-aksen' : 'bg-aksen'}`}
        style={width(value)}
      />
      {previous !== undefined && (
        <span className="mt-0.5 block h-1 rounded-titik bg-tepi" style={width(previous)} />
      )}
    </span>
  )
}
