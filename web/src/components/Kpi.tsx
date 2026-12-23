import type { ReactNode } from 'react'

// Figures side by side on one ruled line, like the totals at the foot of a
// receipt. Wraps to two columns on phones.
export function KpiStrip({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-karbon py-3 sm:flex sm:flex-wrap sm:gap-x-12">
      {children}
    </dl>
  )
}

interface KpiTileProps {
  label: string
  // Already formatted.
  value: string
  // For example a Change against the previous period, or a word about the value.
  children?: ReactNode
}

export function KpiTile({ label, value, children }: KpiTileProps) {
  return (
    <div className="min-w-0">
      <dt className="text-label text-karbon font-stretch-semi-condensed">{label}</dt>
      <dd className="text-total font-bold font-stretch-semi-expanded tabular-nums">{value}</dd>
      {children !== undefined && <dd className="text-label">{children}</dd>}
    </div>
  )
}
