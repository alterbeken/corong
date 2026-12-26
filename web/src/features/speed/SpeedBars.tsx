import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { PeriodBars, PeriodKey } from '../reports/PeriodBars'
import type { ResponseTime } from '../reports/queries'
import { waitGroups } from './waits'

const columns =
  'grid grid-cols-[1fr_7rem] items-center gap-x-4 gap-y-1 sm:grid-cols-[8.5rem_1fr_6.5rem_1fr_7.5rem]'

interface SpeedBarsProps {
  current: ResponseTime
  previous?: ResponseTime
  // Too early to compare win rates, so those of the previous period are left out.
  young: boolean
}

// Two bars per group: how many leads waited that long, and how many of those
// were won. Side by side and not on two axes, so neither is read as the other.
export function SpeedBars({ current, previous, young }: SpeedBarsProps) {
  const groups = waitGroups(current)
  const before = previous === undefined ? [] : waitGroups(previous)
  const both = [...groups, ...before]
  const mostLeads = Math.max(...both.map(({ leads }) => leads))
  const highestRate = Math.max(...(young ? groups : both).map(({ winRate }) => winRate ?? 0))

  return (
    <div className="flex flex-col gap-3">
      <PeriodKey current={current} previous={previous} />
      <div>
        <div aria-hidden="true" className={`${columns} pb-1 text-label text-redup max-sm:hidden`}>
          <span>{t('speed.wait')}</span>
          <span className="col-span-2">{t('speed.leadsAndShare')}</span>
          <span className="col-span-2">{t('metric.win_rate')}</span>
        </div>
        <ol>
          {groups.map((group, index) => {
            const then = before[index]
            return (
              <li
                key={group.key}
                className={`${columns} py-2 ${group.contacted ? '' : 'mt-2 border-t border-garis pt-4'}`}
              >
                <span className="max-sm:col-span-2 max-sm:font-semibold">{group.label}</span>
                <PeriodBars
                  value={group.leads}
                  previous={then?.leads}
                  widest={mostLeads}
                  hollow={!group.contacted}
                />
                <span className="text-right tabular-nums sm:text-left">
                  <strong>{formatNumber(group.leads)}</strong>
                  {group.share !== null && ` (${formatPercent(group.share)})`}
                </span>
                {group.contacted && (
                  <>
                    <PeriodBars
                      value={group.winRate ?? 0}
                      previous={young ? undefined : (then?.winRate ?? undefined)}
                      widest={highestRate}
                    />
                    <span className="text-right tabular-nums sm:text-left">
                      <strong>
                        {group.winRate === null ? '\u2013' : formatPercent(group.winRate)}
                      </strong>
                      <span className="sm:sr-only"> {t('speed.won')}</span>
                      {group.mostlyOpen && (
                        <span className="block text-label text-redup">
                          {t('sources.mostlyOpen')}
                        </span>
                      )}
                    </span>
                  </>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
