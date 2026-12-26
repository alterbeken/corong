import type { ReactNode } from 'react'

import { t } from '../lib/i18n'

// Figures side by side, each in a card of its own.
export function KpiStrip({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] md:gap-3.5">
      {children}
    </dl>
  )
}

// About as high as the figures, so what is below hardly moves when they arrive.
export function KpiLoading() {
  return (
    <div className="min-h-50 rounded-kartu bg-kartu p-4 text-redup sm:px-6 sm:py-5 md:min-h-28.5">
      {t('overview.loading')}
    </div>
  )
}

interface KpiTileProps {
  label: string
  // Already formatted.
  value: string
  // The one figure of the page to see first.
  main?: boolean
  // A row of its own on phones.
  wide?: boolean
  // For example a Change against the previous period, or a word about the value.
  children?: ReactNode
}

export function KpiTile({ label, value, main = false, wide = false, children }: KpiTileProps) {
  const quiet = main ? 'text-hutan-redup' : 'text-redup'
  return (
    <div
      className={`min-w-0 rounded-kartu p-4 sm:px-6 sm:py-4.5 ${wide ? 'max-md:col-span-2' : ''} ${main ? 'bg-hutan text-hutan-teks' : 'bg-kartu'}`}
    >
      <dt className={`text-label ${quiet}`}>{label}</dt>
      <dd className={`tabular-nums ${main ? 'text-utama' : 'text-angka'}`}>{value}</dd>
      {children !== undefined && <dd className={`text-label ${main ? quiet : ''}`}>{children}</dd>}
    </div>
  )
}
