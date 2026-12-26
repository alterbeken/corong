import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { WaitGroup } from './waits'

const columns =
  'grid grid-cols-[1fr_7rem] items-center gap-x-4 gap-y-1 sm:grid-cols-[8.5rem_1fr_3.5rem_1fr_7.5rem]'

// Repeats the number beside it, so screen readers skip it.
function Bar({ value, widest }: { value: number; widest: number }) {
  return (
    <span aria-hidden="true" className="block">
      <span
        className="block h-4 rounded-titik bg-aksen"
        style={{ width: `${String(widest === 0 ? 0 : (value / widest) * 100)}%` }}
      />
    </span>
  )
}

// Two bars per group: how many leads waited that long, and how many of those
// were won. Side by side and not on two axes, so neither is read as the other.
export function SpeedBars({ groups }: { groups: WaitGroup[] }) {
  const mostLeads = Math.max(...groups.map(({ leads }) => leads))
  const highestRate = Math.max(...groups.map(({ winRate }) => winRate ?? 0))
  return (
    <div>
      <div aria-hidden="true" className={`${columns} pb-1 text-label text-redup max-sm:hidden`}>
        <span>{t('speed.wait')}</span>
        <span className="col-span-2">{t('speed.leads')}</span>
        <span className="col-span-2">{t('speed.winRate')}</span>
      </div>
      <ol>
        {groups.map(({ key, label, leads, winRate, mostlyOpen }) => (
          <li key={key} className={`${columns} py-2`}>
            <span className="max-sm:col-span-2 max-sm:font-semibold">{label}</span>
            <Bar value={leads} widest={mostLeads} />
            <span className="tabular-nums">
              <strong>{formatNumber(leads)}</strong>
              <span className="sm:sr-only"> {t('speed.leadsUnit')}</span>
            </span>
            <Bar value={winRate ?? 0} widest={highestRate} />
            <span className="tabular-nums">
              <strong>{winRate === null ? '\u2013' : formatPercent(winRate)}</strong>
              <span className="sm:sr-only"> {t('speed.won')}</span>
              {mostlyOpen && (
                <span className="block text-label text-redup">{t('sources.mostlyOpen')}</span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
